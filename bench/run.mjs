/**
 * Bench runner.
 *
 * Runs the labeled set through every selected decision model, one request per
 * example, and writes raw results plus the metrics that decide the default.
 *
 *   OPENROUTER_API_KEY=... node bench/run.mjs --models all --max-cost-usd 0.50
 *
 * There is a spend guard on purpose: the catalog has 47 models and 157 examples,
 * and that is 7,379 calls nobody wants as a surprise invoice. The estimate is
 * printed before the first request, and the run stops the moment the measured
 * cost reaches the cap.
 */
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const BUILD_DIR = join(ROOT, 'bench/.build');
const LIB = join(BUILD_DIR, 'lib.mjs');
const DATASET = join(ROOT, 'bench/dataset.jsonl');

function parseArgs(argv) {
  const args = { models: 'shortlist', limit: 0, concurrency: 6, maxCostUsd: 0.5, threshold: 0.5, yes: false, label: '' };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const value = () => argv[++i];
    switch (arg) {
      case '--models': args.models = value(); break;
      case '--limit': args.limit = Number(value()); break;
      case '--concurrency': args.concurrency = Number(value()); break;
      case '--max-cost-usd': args.maxCostUsd = Number(value()); break;
      case '--threshold': args.threshold = Number(value()); break;
      case '--label': args.label = value(); break;
      case '--yes': args.yes = true; break;
      default: throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

/** One request per model per example, so a failure is one row, not one model. */
const SHORTLIST = [
  'typesafe/jev-1.14',
  'liquid/d1.3-ultra',
  'microsoft/microsoft-decision-1.1',
  'baseten/groundhog-1',
  'heygen/heygen-decision-1',
];

async function loadLib() {
  await mkdir(BUILD_DIR, { recursive: true });
  await build({
    entryPoints: [join(ROOT, 'bench/lib.ts')],
    outfile: LIB,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node20',
    logLevel: 'warning',
  });
  return import(`${LIB}?t=${Date.now()}`);
}

function readDataset(limit, label) {
  if (!existsSync(DATASET)) throw new Error(`dataset not found at ${DATASET}`);
  const rows = readFileSync(DATASET, 'utf8')
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => JSON.parse(line));
  const filtered = label ? rows.filter((row) => row.label === label) : rows;
  return limit > 0 ? filtered.slice(0, limit) : filtered;
}

/** Rough token estimate: four characters per token plus the question overhead. */
function estimateTokens(text, parentText = '') {
  return Math.ceil((text.length + (parentText?.length ?? 0)) / 4) + 420;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const apiKey = process.env.OPENROUTER_API_KEY ?? '';
  if (!apiKey) throw new Error('set OPENROUTER_API_KEY before running the bench');

  const lib = await loadLib();
  const dataset = readDataset(args.limit, args.label);
  if (dataset.length === 0) throw new Error('the dataset selection is empty');

  const catalog = await lib.listModels(apiKey);
  const available = new Map(catalog.map((model) => [model.id, model]));
  const wanted = args.models === 'all' ? catalog.map((model) => model.id) : args.models === 'shortlist' ? SHORTLIST : args.models.split(',').map((m) => m.trim());
  const models = wanted.filter((id) => available.has(id));
  const missing = wanted.filter((id) => !available.has(id));
  if (missing.length > 0) console.error(`not in the live catalog, skipped: ${missing.join(', ')}`);
  if (models.length === 0) throw new Error('no selected model is in the live catalog');

  const estimate = models.reduce((total, id) => {
    const price = available.get(id).promptPricePerToken;
    const perModel = dataset.reduce((sum, example) => sum + price * estimateTokens(example.text, example.parentText), 0);
    return total + perModel;
  }, 0);

  console.log(`dataset: ${dataset.length} examples · models: ${models.length} · calls: ${dataset.length * models.length}`);
  for (const id of models) {
    const price = available.get(id).promptPricePerToken;
    const perModel = dataset.reduce((sum, example) => sum + price * estimateTokens(example.text, example.parentText), 0);
    console.log(`  ${id.padEnd(38)} $${perModel.toFixed(5)} for ${dataset.length} calls`);
  }
  console.log(
    `estimate: $${estimate.toFixed(4)} (a floor, not a forecast: the measured run came in 2.4x higher) · cap: $${args.maxCostUsd.toFixed(2)}`,
  );
  if (estimate > args.maxCostUsd && !args.yes) {
    throw new Error(
      `the estimate $${estimate.toFixed(4)} is above the cap $${args.maxCostUsd.toFixed(2)}. Raise --max-cost-usd or pass --yes to run with the stop guard anyway.`,
    );
  }

  const rows = [];
  let spent = 0;
  let stopped = false;
  const tasks = [];
  for (const model of models) {
    for (const example of dataset) tasks.push({ model, example });
  }

  let cursor = 0;
  async function worker() {
    for (;;) {
      if (stopped) return;
      const index = cursor;
      cursor += 1;
      if (index >= tasks.length) return;
      const { model, example } = tasks[index];
      const startedAt = Date.now();
      try {
        const response = await lib.decide({
          apiKey,
          model,
          state: lib.buildState({
            id: example.id,
            handle: 'example',
            text: example.text,
            parentText: example.parentText ?? '',
            kind: example.kind === 'reply' ? 'reply' : 'post',
            hasMedia: false,
          }),
          questions: lib.QUESTIONS,
          sessionId: 'ai-reply-detector-bench',
        });
        const latencyMs = Date.now() - startedAt;
        const cost = response.usage?.cost ?? 0;
        spent += cost;
        const noul = lib.readNoul(response.answers, 'is_ai_generated');
        const choice = lib.readChoice(response.answers, 'authorship');
        const score = lib.readScore(response.answers, 'ai_signal_strength');
        rows.push({
          id: example.id,
          model,
          label: example.label,
          noul: noul.noul,
          choice: choice?.choice,
          score: score?.score,
          latencyMs,
          costUsd: cost,
        });
        if (spent >= args.maxCostUsd) {
          stopped = true;
          console.error(`\nspend cap reached: $${spent.toFixed(5)} · stopping with ${tasks.length - index - 1} calls left`);
        }
      } catch (error) {
        rows.push({ id: example.id, model, label: example.label, error: `${error.name}: ${error.message}`.slice(0, 200) });
        console.error(`  ${model} · ${example.id} · ${error.kind ?? 'error'}: ${error.message}`);
      }
      if (index % 40 === 0) process.stdout.write(`\r${index}/${tasks.length} calls · $${spent.toFixed(5)}`);
    }
  }

  const startedAt = Date.now();
  await Promise.all(Array.from({ length: Math.max(1, args.concurrency) }, () => worker()));
  const durationMs = Date.now() - startedAt;

  const summary = lib.computeSummary(rows, models, args.threshold);
  const ranked = lib.rankModels(summary.models);
  const stamp = new Date().toISOString().slice(0, 10);
  // A partial run must never overwrite the evidence of a full one.
  const suffix = `${args.label ? `-${args.label}` : ''}${args.limit > 0 ? `-limit${args.limit}` : ''}`;
  const base = join(ROOT, 'docs/evidence', `bench-${stamp}${suffix}`);
  await mkdir(dirname(base), { recursive: true });

  const payload = {
    ranAt: new Date().toISOString(),
    dataset: { path: 'bench/dataset.jsonl', examples: dataset.length, label: args.label || 'all' },
    threshold: args.threshold,
    spend: { estimateUsd: Number(estimate.toFixed(6)), measuredUsd: Number(spent.toFixed(6)), capUsd: args.maxCostUsd, stopped },
    durationMs,
    models,
    summary: ranked,
    rows,
  };
  await writeFile(`${base}.json`, `${JSON.stringify(payload, null, 2)}\n`);

  const header = 'model,id,label,noul,choice,score,latency_ms,cost_usd,error';
  const csv = rows.map((r) =>
    [r.model, r.id, r.label, r.noul ?? '', r.choice ?? '', r.score ?? '', r.latencyMs ?? '', r.costUsd ?? '', r.error ?? '']
      .map((cell) => (typeof cell === 'string' && cell.includes(',') ? `"${cell}"` : cell))
      .join(','),
  );
  await writeFile(`${base}.csv`, `${[header, ...csv].join('\n')}\n`);

  console.log('\n\n| model | acc | prec | recall | FPR | Brier | p50 | p95 | $/1k |');
  console.log('| --- | --- | --- | --- | --- | --- | --- | --- | --- |');
  for (const m of ranked) {
    console.log(
      `| ${m.model} | ${m.accuracy.toFixed(3)} | ${m.precision.toFixed(3)} | ${m.recall.toFixed(3)} | ${m.falsePositiveRate.toFixed(3)} | ${m.brier.toFixed(3)} | ${Math.round(m.latencyP50Ms)} ms | ${Math.round(m.latencyP95Ms)} ms | $${m.costPer1kUsd.toFixed(3)} |`,
    );
  }
  const ratio = estimate > 0 ? spent / estimate : 0;
  console.log(`\nmeasured $${spent.toFixed(6)} in ${(durationMs / 1000).toFixed(1)}s · wrote ${base}.json and .csv`);
  if (ratio > 1.5) {
    console.log(
      `the floor was $${estimate.toFixed(4)} and the real cost was ${ratio.toFixed(1)}x that. Raise the cap before a bigger run.`,
    );
  }
}

await main();
