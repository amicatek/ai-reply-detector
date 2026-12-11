import { computeSummary, rankModels } from '../shared/metrics';
import type { BenchRow, ModelMetrics } from '../shared/metrics';
import { loadApiKey, loadSettings } from '../shared/settings';
import type { DecisionModel } from '../shared/types';
import type { Request, ResponseFor } from '../shared/messages';

/**
 * Bench page. Same dataset, same questions and same client as the timeline; it
 * only swaps the gate for a metrics table.
 *
 * The page talks to the service worker, so the key never reaches this document.
 */

type Example = { id: string; text: string; kind: string; label: BenchRow['label']; parentText?: string };

/**
 * The dataset is shipped next to this page (`bench/dataset.json`, generated from
 * `bench/dataset.jsonl` at build time), so one file stays the source of truth.
 */
let examples: Example[] = [];

async function loadDataset(): Promise<void> {
  const response = await fetch(chrome.runtime.getURL('bench/dataset.json'));
  if (!response.ok) throw new Error(`dataset not found (${response.status})`);
  examples = (await response.json()) as Example[];
}

const $ = <T extends HTMLElement>(id: string): T => {
  const element = document.getElementById(id);
  if (!element) throw new Error(`missing #${id}`);
  return element as T;
};

const send = <T extends Request>(request: T): Promise<ResponseFor<T>> =>
  chrome.runtime.sendMessage(request) as Promise<ResponseFor<T>>;

let stopRequested = false;
let lastResult: { models: ModelMetrics[]; rows: BenchRow[]; threshold: number } | null = null;

function setStatus(message: string): void {
  $('status').textContent = message;
}

async function renderModels(): Promise<void> {
  const container = $('models');
  container.innerHTML = '';
  const response = await send({ type: 'listModels' });
  if (!response.ok) {
    setStatus(`Could not load the catalog: ${response.message}`);
    return;
  }
  const preferred = ['typesafe/jev-1.14', 'liquid/d1.3-ultra', 'microsoft/microsoft-decision-1.1'];
  for (const model of response.models as DecisionModel[]) {
    const label = document.createElement('label');
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.value = model.id;
    checkbox.checked = preferred.includes(model.id) || model.id === (await loadSettings()).model;
    const perMillion = model.promptPricePerToken * 1_000_000;
    label.append(checkbox, document.createTextNode(`${model.id} (${perMillion === 0 ? 'free' : `$${perMillion.toFixed(2)}/M`})`));
    container.append(label);
  }
}

function selectedModels(): string[] {
  return Array.from(document.querySelectorAll<HTMLInputElement>('#models input:checked')).map((input) => input.value);
}

function renderTable(models: ModelMetrics[], threshold: number): void {
  const ranked = rankModels(models);
  const rows = ranked
    .map((m, index) => {
      const cells = [
        m.model,
        m.accuracy.toFixed(3),
        m.precision.toFixed(3),
        m.recall.toFixed(3),
        m.falsePositiveRate.toFixed(3),
        m.brier.toFixed(3),
        `${Math.round(m.latencyP50Ms)} ms`,
        `${Math.round(m.latencyP95Ms)} ms`,
        `$${m.costPer1kUsd.toFixed(3)}`,
        `${m.errors}`,
      ];
      const className = index === 0 ? ' class="best"' : '';
      return `<tr${className}>${cells.map((cell) => `<td>${cell}</td>`).join('')}</tr>`;
    })
    .join('');
  $('table').innerHTML = `<table><thead><tr>
    <th>model</th><th>acc</th><th>prec</th><th>recall</th><th>FPR</th><th>Brier</th>
    <th>p50</th><th>p95</th><th>$/1k</th><th>errors</th>
  </tr></thead><tbody>${rows}</tbody></table>
  <p class="hint">Threshold ${threshold}. Sorted by false positive rate, then accuracy, then cost.</p>`;
}

async function run(): Promise<void> {
  const models = selectedModels();
  if (models.length === 0) {
    setStatus('Pick at least one model.');
    return;
  }
  const settings = await loadSettings();
  if (!settings.consentToSendText) {
    setStatus('Turn on the privacy checkbox in the popup first: the bench sends post text to OpenRouter.');
    return;
  }
  const apiKey = await loadApiKey();
  if (!apiKey) {
    setStatus('Save your OpenRouter key in the popup first.');
    return;
  }

  if (examples.length === 0) await loadDataset();
  const limit = Math.min(Number($<HTMLInputElement>('limit').value) || 20, examples.length);
  const concurrency = Math.min(Number($<HTMLInputElement>('concurrency').value) || 4, 8);
  const cap = Number($<HTMLInputElement>('cap').value) || 0.05;
  const threshold = Number($<HTMLInputElement>('threshold').value) || 0.5;
  const subset = examples.slice(0, limit);

  stopRequested = false;
  $<HTMLButtonElement>('start').disabled = true;
  $<HTMLButtonElement>('stop').disabled = false;
  $<HTMLButtonElement>('download').disabled = true;

  const rows: BenchRow[] = [];
  let spent = 0;
  const startedAt = Date.now();
  const tasks = models.flatMap((model) => subset.map((example) => ({ model, example })));
  let cursor = 0;
  let done = 0;

  const worker = async () => {
    for (;;) {
      if (stopRequested || spent >= cap) return;
      const index = cursor++;
      if (index >= tasks.length) return;
      const task = tasks[index];
      if (!task) return;
      const { model, example } = task;
      const response = await send({
        type: 'classify',
        post: {
          id: example.id,
          handle: 'bench',
          text: example.text,
          parentText: example.parentText ?? '',
          kind: example.kind === 'reply' ? 'reply' : 'post',
          hasMedia: false,
        },
      });
      done += 1;
      if (!response.ok) {
        rows.push({ id: example.id, model, label: example.label, error: response.kind });
      } else {
        const { classification } = response;
        spent += classification.costUsd;
        rows.push({
          id: example.id,
          model,
          label: example.label,
          noul: classification.aiProbability,
          latencyMs: classification.latencyMs,
          costUsd: classification.costUsd,
        });
      }
      setStatus(`${done}/${tasks.length} calls · $${spent.toFixed(5)} of $${cap.toFixed(3)} · ${((Date.now() - startedAt) / 1000).toFixed(0)}s`);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  lastResult = { models: computeSummary(rows, models, threshold).models, rows, threshold };
  renderTable(lastResult.models, threshold);
  setStatus(
    `${done} of ${tasks.length} calls done, $${spent.toFixed(5)} spent${stopRequested ? ' (stopped)' : ''}${spent >= cap ? ' (cap reached)' : ''}.`,
  );
  $<HTMLButtonElement>('start').disabled = false;
  $<HTMLButtonElement>('stop').disabled = true;
  $<HTMLButtonElement>('download').disabled = lastResult === null;
}

function download(): void {
  if (!lastResult) return;
  const payload = {
    ranAt: new Date().toISOString(),
    source: 'extension bench page',
    dataset: { examples: examples.length, used: new Set(lastResult.rows.map((row) => row.id)).size },
    threshold: lastResult.threshold,
    summary: lastResult.models,
    rows: lastResult.rows,
  };
  const blob = new Blob([`${JSON.stringify(payload, null, 2)}\n`], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `bench-${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

$('start').addEventListener('click', () => {
  void run();
});
$('stop').addEventListener('click', () => {
  stopRequested = true;
  setStatus('stopping after the calls in flight...');
});
$('download').addEventListener('click', download);

void (async () => {
  await renderModels();
  try {
    await loadDataset();
  } catch (error) {
    setStatus(`Could not load the dataset: ${(error as Error).message}`);
  }
})();
