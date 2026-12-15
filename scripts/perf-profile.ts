import { spawn } from 'node:child_process';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

await mkdir('perf-results', { recursive: true });
if (process.env.PERF_PROFILE_SUMMARY_ONLY !== '1') {
  const processEnv = {
    ...process.env,
    STORAGE_MODE: process.env.STORAGE_MODE ?? 'postgres',
    PORT: process.env.PORT ?? '3000',
    CPU_PROFILE_SHUTDOWN: '1',
  };
  const server = spawn(
    process.execPath,
    [
      '--cpu-prof',
      `--cpu-prof-dir=${path.resolve('perf-results')}`,
      '--import',
      'tsx',
      'src/server.ts',
    ],
    { env: processEnv, stdio: ['ignore', 'inherit', 'inherit', 'ipc'] },
  );
  const base = `http://127.0.0.1:${processEnv.PORT}`;
  try {
    let ready = false;
    for (let i = 0; i < 60; i++) {
      try {
        if ((await fetch(`${base}/health`)).ok) {
          ready = true;
          break;
        }
      } catch {
        // Retry until the server is ready.
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    if (!ready) throw new Error('Profile server did not become healthy');
    const loadArgs = [
      'node_modules/tsx/dist/cli.mjs',
      'scripts/perf-load.ts',
      ...(process.env.PERF_MODE === 'optimized' ? ['--mode=optimized'] : []),
    ];
    const load = spawn(process.execPath, loadArgs, {
      env: processEnv,
      stdio: 'inherit',
    });
    const code = await new Promise<number>((resolve, reject) => {
      load.once('error', reject);
      load.once('exit', (value) => resolve(value ?? 1));
    });
    if (code !== 0) throw new Error(`Load harness exited with ${code}`);
  } finally {
    server.send({ type: 'profile-stop' });
    await new Promise<void>((resolve) => {
      if (server.exitCode !== null) resolve();
      else {
        server.once('exit', () => resolve());
        setTimeout(() => {
          server.kill();
          resolve();
        }, 15000).unref();
      }
    });
  }
}
const files = (await readdir('perf-results'))
  .filter((file) => file.startsWith('eventflow-cpu-profile-'))
  .sort();
const profileFile = files.at(-1);
if (!profileFile) throw new Error('Node did not produce a .cpuprofile');
const profile = JSON.parse(
  await readFile(path.join('perf-results', profileFile), 'utf8'),
) as {
  nodes: {
    id: number;
    callFrame: { functionName: string; url: string; lineNumber: number };
    hitCount?: number;
    children?: number[];
  }[];
  samples?: number[];
  timeDeltas?: number[];
};
const self = new Map<number, number>();
for (let i = 0; i < (profile.samples?.length ?? 0); i++)
  self.set(
    profile.samples![i]!,
    (self.get(profile.samples![i]!) ?? 0) + (profile.timeDeltas?.[i] ?? 0),
  );
const totals = new Map<number, number>();
const parents = new Map<number, number>();
for (const node of profile.nodes)
  for (const child of node.children ?? []) parents.set(child, node.id);
for (const [id, duration] of self) {
  let current: number | undefined = id;
  while (current !== undefined) {
    totals.set(current, (totals.get(current) ?? 0) + duration);
    current = parents.get(current);
  }
}
const rows = profile.nodes
  .map((node) => ({
    name: node.callFrame.functionName || '(anonymous)',
    source: `${node.callFrame.url}:${node.callFrame.lineNumber + 1}`,
    selfMs: (self.get(node.id) ?? 0) / 1000,
    totalMs: (totals.get(node.id) ?? 0) / 1000,
  }))
  .sort((a, b) => b.selfMs - a.selfMs)
  .slice(0, 10);
await writeFile(
  'perf-results/cpu-profile-summary.md',
  `# CPU profile summary\n\nProfile: ${profileFile}\n\n| Function | Source | Self ms | Total ms |\n|---|---|---:|---:|\n${rows.map((row) => `| ${row.name} | ${row.source} | ${row.selfMs.toFixed(2)} | ${row.totalMs.toFixed(2)} |`).join('\n')}\n`,
);
console.log('Wrote perf-results/cpu-profile-summary.md');
