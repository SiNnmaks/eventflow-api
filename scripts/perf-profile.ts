import { spawn } from 'node:child_process';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

await mkdir('perf-results', { recursive: true });
const processEnv = {
  ...process.env,
  STORAGE_MODE: process.env.STORAGE_MODE ?? 'postgres',
  PORT: process.env.PORT ?? '3000',
};
const server = spawn(
  process.execPath,
  [
    '--cpu-prof',
    '--cpu-prof-dir=perf-results',
    'node_modules/tsx/dist/cli.mjs',
    'src/server.ts',
  ],
  { env: processEnv, stdio: 'inherit' },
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
  const load = spawn(
    process.execPath,
    ['node_modules/tsx/dist/cli.mjs', 'scripts/perf-load.ts'],
    { env: processEnv, stdio: 'inherit' },
  );
  const code = await new Promise<number>((resolve, reject) => {
    load.once('error', reject);
    load.once('exit', (value) => resolve(value ?? 1));
  });
  if (code !== 0) throw new Error(`Load harness exited with ${code}`);
} finally {
  server.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    if (server.exitCode !== null) resolve();
    else {
      server.once('exit', () => resolve());
      setTimeout(() => {
        server.kill('SIGKILL');
        resolve();
      }, 15000).unref();
    }
  });
}
const files = (await readdir('perf-results'))
  .filter((file) => file.endsWith('.cpuprofile'))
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
const visit = (id: number, duration: number) => {
  totals.set(id, (totals.get(id) ?? 0) + duration);
  const node = profile.nodes.find((item) => item.id === id);
  for (const child of node?.children ?? []) visit(child, duration);
};
for (const [id, duration] of self) visit(id, duration);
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
