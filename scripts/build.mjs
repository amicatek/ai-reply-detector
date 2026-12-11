import { build, context } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';

const watch = process.argv.includes('--watch');
const outdir = 'dist';

const entries = [
  { in: 'src/background/service-worker.ts', out: 'background/service-worker', format: 'esm' },
  { in: 'src/content/content-script.ts', out: 'content/content-script', format: 'iife' },
  { in: 'src/popup/popup.ts', out: 'popup/popup', format: 'iife' },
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
];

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
  console.log(`built extension into ${outdir}/`);
}
