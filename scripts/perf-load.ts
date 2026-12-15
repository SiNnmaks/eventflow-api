import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import postgres from 'postgres';

const base = process.env.PERF_BASE_URL ?? 'http://127.0.0.1:3000';
const mode =
  process.argv.find((arg) => arg.startsWith('--mode='))?.split('=')[1] ??
  'baseline';
const output = mode === 'optimized' ? 'optimized' : 'baseline';
const url =
  process.env.DATABASE_URL ??
  'postgres://eventflow:eventflow@localhost:5439/eventflow';
const sql = postgres(url, { max: 1 });
type Sample = {
  p50: number;
  p95: number;
  p99: number;
  rps: number;
  requests: number;
  errors: number;
  elapsedMs: number;
  eventLoopLagMs: number;
  rss: number;
  heapUsed: number;
  healthP95Ms?: number;
  healthP99Ms?: number;
};
const percentile = (values: number[], p: number) =>
  values.length
    ? values[Math.min(values.length - 1, Math.ceil(values.length * p) - 1)]!
    : 0;
const results: Record<string, Sample[]> = {};
const paths = ['/api/v1/bookings', '/api/v1/events'];

async function runScenario(
  name: string,
  operation: () => Promise<Response>,
  seconds = 10,
  concurrency = 8,
) {
  const repeats: Sample[] = [];
  for (let repeat = 0; repeat < 3; repeat++) {
    const latencies: number[] = [];
    let errors = 0;
    let requests = 0;
    const loop = monitorEventLoopDelay({ resolution: 20 });
    loop.enable();
    const healthLatencies: number[] = [];
    let healthPoll: NodeJS.Timeout | undefined;
    let healthPollBusy = false;
    if (name === 'S2 booking writes') {
      healthPoll = setInterval(() => {
        if (healthPollBusy) return;
        healthPollBusy = true;
        const tick = performance.now();
        void fetch(`${base}/health`)
          .then((response) => response.arrayBuffer())
          .then(() => healthLatencies.push(performance.now() - tick))
          .catch(() => undefined)
          .finally(() => {
            healthPollBusy = false;
          });
      }, 200);
    }
    const start = performance.now();
    const until = start + seconds * 1000;
    await Promise.all(
      Array.from({ length: concurrency }, async () => {
        while (performance.now() < until) {
          const tick = performance.now();
          try {
            const response = await operation();
            await response.arrayBuffer();
            if (!response.ok) errors++;
          } catch {
            errors++;
          }
          latencies.push(performance.now() - tick);
          requests++;
        }
      }),
    );
    if (healthPoll) clearInterval(healthPoll);
    const elapsedMs = performance.now() - start;
    loop.disable();
    latencies.sort((a, b) => a - b);
    const memory = process.memoryUsage();
    repeats.push({
      p50: percentile(latencies, 0.5),
      p95: percentile(latencies, 0.95),
      p99: percentile(latencies, 0.99),
      rps: requests / (elapsedMs / 1000),
      requests,
      errors,
      elapsedMs,
      eventLoopLagMs: loop.mean / 1e6,
      rss: memory.rss,
      heapUsed: memory.heapUsed,
      ...(healthLatencies.length
        ? {
            healthP95Ms: percentile(
              healthLatencies.sort((a, b) => a - b),
              0.95,
            ),
            healthP99Ms: percentile(healthLatencies, 0.99),
          }
        : {}),
    });
  }
  results[name] = repeats;
}

try {
  const versionResponse = await fetch(`${base}/version`);
  if (!versionResponse.ok) throw new Error('Server /version is unavailable');
  const version = (await versionResponse.json()) as { commitSha?: string };
  const health = await fetch(`${base}/health`);
  if (!health.ok) throw new Error('Server /health check failed');
  await runScenario('S1 bookings', () =>
    fetch(`${base}${paths[0]}?status=confirmed`),
  );
  await runScenario('S1 events', () =>
    fetch(`${base}${paths[1]}?status=planned`),
  );
  await runScenario(
    'S2 booking writes',
    () =>
      fetch(`${base}/api/v1/bookings`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-user-id': '00000000-0000-4000-8000-000000000001',
        },
        body: JSON.stringify({
          eventId: '00000000-0000-4000-8000-000000001000',
          venueId: '00000000-0000-4000-8000-000000000001',
          serviceIds: [],
        }),
      }),
    10,
    4,
  );
  await runScenario(
    'S3 venue summary',
    () => fetch(`${base}/api/v1/analytics/venues-summary`),
    10,
    8,
  );
  const plans: Record<string, unknown> = {};
  for (const [name, query] of Object.entries({
    S1: "SELECT id,status,created_at FROM bookings WHERE status='confirmed' ORDER BY created_at,id LIMIT 100",
    S2: "SELECT b.id FROM bookings b JOIN events e ON e.id=b.event_id WHERE b.venue_id='00000000-0000-4000-8000-000000000001' AND b.status='confirmed' AND e.start_time < TIMESTAMPTZ '2025-01-01 10:00:00+00' AND e.end_time > TIMESTAMPTZ '2025-01-01 09:00:00+00' LIMIT 1",
    S3: 'SELECT v.id,count(b.id),sum(b.total_cents) FROM venues v LEFT JOIN bookings b ON b.venue_id=v.id GROUP BY v.id',
  })) {
    plans[name] = (
      await sql.unsafe(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${query}`)
    ).map((row) => row['QUERY PLAN']);
  }
  const stats = Object.fromEntries(
    Object.entries(results).map(([name, samples]) => [
      name,
      {
        repeats: samples,
        minRps: Math.min(...samples.map((x) => x.rps)),
        medianRps: percentile(
          samples.map((x) => x.rps).sort((a, b) => a - b),
          0.5,
        ),
        maxRps: Math.max(...samples.map((x) => x.rps)),
        cpuVsPoolWait:
          'CPU and pool wait are not separately instrumented by this harness; event loop lag and request latency are recorded.',
      },
    ]),
  );
  const serverMetrics = await (
    await fetch(`${base}/internal/perf`)
  )
    .json()
    .catch(() => null);
  const metrics = {
    generatedAt: new Date().toISOString(),
    mode,
    baseUrl: base,
    commitSha: version.commitSha ?? 'unknown',
    node: process.version,
    database: (await sql`SELECT version() AS version`)[0]?.version,
    serverTelemetry: serverMetrics,
    scenarios: stats,
    explainAnalyzeBuffers: plans,
  };
  await mkdir('perf-results', { recursive: true });
  await writeFile(
    `perf-results/${output}-metrics.json`,
    JSON.stringify(metrics, null, 2),
  );
  const report = [
    `# ${output === 'baseline' ? 'Baseline' : 'Optimized'} performance report`,
    '',
    `Commit SHA: ${metrics.commitSha}`,
    `Generated: ${metrics.generatedAt}`,
    `Database: ${metrics.database}`,
    '',
    '## Scenario metrics',
    '',
    '| Scenario | p50 ms | p95 ms | p99 ms | RPS min / median / max | Health p95 ms | Errors |',
    '|---|---:|---:|---:|---:|---:|---:|',
    ...Object.entries(results).map(([name, samples]) => {
      const sorted = (key: keyof Sample) =>
        samples.map((s) => s[key] as number).sort((a, b) => a - b);
      return `| ${name} | ${percentile(sorted('p50'), 0.5).toFixed(2)} | ${percentile(sorted('p95'), 0.5).toFixed(2)} | ${percentile(sorted('p99'), 0.5).toFixed(2)} | ${Math.min(...samples.map((s) => s.rps)).toFixed(2)} / ${percentile(sorted('rps'), 0.5).toFixed(2)} / ${Math.max(...samples.map((s) => s.rps)).toFixed(2)} | ${percentile(
        samples.map((s) => s.healthP95Ms ?? 0).sort((a, b) => a - b),
        0.5,
      ).toFixed(2)} | ${samples.reduce((n, s) => n + s.errors, 0)} |`;
    }),
    '',
    '## EXPLAIN (ANALYZE, BUFFERS)',
    ...Object.entries(plans).flatMap(([name, plan]) => [
      `### ${name}`,
      '```text',
      ...(plan as string[]),
      '```',
    ]),
    '',
    'CPU vs pool wait: request-level CPU and pool acquisition timing are not available in the current postgres.js instrumentation.',
    `Server request telemetry and RAM: ${JSON.stringify(serverMetrics)}`,
  ];
  await writeFile(`perf-results/${output}-report.md`, report.join('\n'));
  if (output === 'optimized') {
    const baseline = JSON.parse(
      await readFile('perf-results/baseline-metrics.json', 'utf8'),
    ) as typeof metrics;
    const median = (values: number[]) =>
      percentile(
        [...values].sort((a, b) => a - b),
        0.5,
      );
    const explainDetails = (value: typeof metrics, key: string) => {
      const lines = value.explainAnalyzeBuffers[key] as string[];
      const operator =
        lines
          .find((line) =>
            /Parallel Seq Scan|Seq Scan|Index Only Scan|Index Scan|Nested Loop|Hash Right Join/.test(
              line,
            ),
          )
          ?.trim() ?? 'plan details unavailable';
      const elapsed =
        lines.find((line) => line.includes('Execution Time:'))?.trim() ??
        'execution time unavailable';
      const buffers =
        lines.find((line) => line.trim().startsWith('Buffers:'))?.trim() ??
        'buffer details unavailable';
      return `${operator}; ${elapsed}; ${buffers}`;
    };
    const comparison = [
      `# Baseline vs Optimized`,
      '',
      `Baseline SHA: ${baseline.commitSha}; optimized SHA: ${metrics.commitSha}`,
      '',
      '| Scenario | Metric | Baseline | Optimized |',
      '|---|---|---:|---:|',
      ...Object.keys(results).flatMap((name) => {
        const before = baseline.scenarios[name]?.repeats ?? [];
        const after = results[name] ?? [];
        return ['p50', 'p95', 'p99', 'rps'].map(
          (metric) =>
            `| ${name} | ${metric} | ${median(before.map((item) => item[metric as keyof Sample] as number)).toFixed(2)} | ${median(after.map((item) => item[metric as keyof Sample] as number)).toFixed(2)} |`,
        );
      }),
      '',
      '## EXPLAIN comparison',
      '',
      '| Query | Baseline | Optimized |',
      '|---|---|---|',
      ...['S1', 'S2', 'S3'].map(
        (key) =>
          `| ${key} | ${explainDetails(baseline, key)} | ${explainDetails(metrics, key)} |`,
      ),
      '',
      'The baseline S2 plan uses a venue/status probe; optimized S2 uses the actual venue and event time-overlap join. Read these plans in context; their predicates differ.',
      'Full EXPLAIN (ANALYZE, BUFFERS) output is preserved in baseline-report.md and optimized-report.md.',
    ];
    await writeFile('perf-results/comparison.md', comparison.join('\n'));
  }
  console.log(
    `Wrote perf-results/${output}-report.md and ${output}-metrics.json`,
  );
} finally {
  await sql.end();
}
