import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const outdir = 'dist';

const entries = [
  { in: 'src/background/service-worker.ts', out: 'background/service-worker', format: 'esm' },
  { in: 'src/content/content-script.ts', out: 'content/content-script', format: 'iife' },
  { in: 'src/popup/popup.ts', out: 'popup/popup', format: 'iife' },
  { in: 'src/bench/bench.ts', out: 'bench/bench', format: 'iife' },
];

const common = {
  bundle: true,
  target: ['chrome116'],
  sourcemap: true,
  logLevel: 'info',
  define: { 'process.env.NODE_ENV': '"production"' },
};

const staticFiles = [
  ['manifest.json', 'manifest.json'],
  ['src/popup/popup.html', 'popup/popup.html'],
  ['src/popup/popup.css', 'popup/popup.css'],
  ['src/content/content-script.css', 'content/content-script.css'],
  ['src/bench/bench.html', 'bench/bench.html'],
  ['src/bench/bench.css', 'bench/bench.css'],
];

/**
 * The dataset is JSONL in the repository (one example per line, easy to diff)
 * and JSON in the build (easy to fetch from the extension page).
 */
async function writeDatasetJson() {
  const { readFile } = await import('node:fs/promises');
  const raw = await readFile(new URL('../bench/dataset.jsonl', import.meta.url), 'utf8');
  const rows = raw
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  await mkdir(new URL(`../${outdir}/bench`, import.meta.url), { recursive: true });
  await cp(new URL('../bench/dataset.jsonl', import.meta.url), new URL(`../${outdir}/bench/dataset.jsonl`, import.meta.url));
  const { writeFile } = await import('node:fs/promises');
  await writeFile(new URL(`../${outdir}/bench/dataset.json`, import.meta.url), `${JSON.stringify(rows, null, 2)}\n`);
}

async function copyStatic() {
  for (const [from, to] of staticFiles) {
    await mkdir(new URL(`../${outdir}/${to.split('/').slice(0, -1).join('/')}`, import.meta.url), { recursive: true });
    await cp(new URL(`../${from}`, import.meta.url), new URL(`../${outdir}/${to}`, import.meta.url));
  }
}

if (!watch) {
  await rm(outdir, { recursive: true, force: true });
}

if (watch) {
  const contexts = await Promise.all(
    entries.map((e) =>
      context({
        ...common,
        entryPoints: [e.in],
        outfile: `${outdir}/${e.out}.js`,
        format: e.format,
      }),
    ),
  );
  await Promise.all(contexts.map((c) => c.watch()));
  await copyStatic();
  await writeDatasetJson();
  console.log('watching for changes...');
} else {
  if (!existsSync('src')) throw new Error('run from the repository root');
  await Promise.all(
    entries.map((e) =>
      build({
        ...common,
        entryPoints: [e.in],
        outfile: `${outdir}/${e.out}.js`,
        format: e.format,
      }),
    ),
  );
  await copyStatic();
  await writeDatasetJson();
  console.log(`built extension into ${outdir}/`);
}
