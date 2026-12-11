/**
 * Bench metrics. One implementation, used by the Node runner and by the
 * in-browser bench page, and covered by tests.
 *
 * The label decides the truth, the threshold turns a probability into a yes or
 * no, and everything below is plain arithmetic on those two facts.
 */

export type BenchLabel = 'human' | 'ai' | 'ai_engagement_bait' | 'unsure';

export type BenchRow = {
  id: string;
  model: string;
  label: BenchLabel;
  /** Probability from the `noul` question, 0 to 1. Absent when the call failed. */
  noul?: number;
  choice?: string;
  score?: number;
  latencyMs?: number;
  costUsd?: number;
  error?: string;
};

export type ModelMetrics = {
  model: string;
  /** Examples with a usable answer. Failed calls are counted separately. */
  answered: number;
  errors: number;
  /** Examples whose label is not `unsure`. These feed every metric below. */
  judged: number;
  tp: number;
  fp: number;
  tn: number;
  fn: number;
  accuracy: number;
  precision: number;
  recall: number;
  /** False positive rate: calling a person AI. The mistake that costs credibility. */
  falsePositiveRate: number;
  /** Brier score over the judged examples. Lower is better; 0.25 is a coin flip. */
  brier: number;
  latencyP50Ms: number;
  latencyP95Ms: number;
  totalCostUsd: number;
  costPer1kUsd: number;
  /** Examples labelled `unsure` that the model answered anyway. */
  unsureAnswered: number;
};

export type BenchSummary = {
  threshold: number;
  rows: number;
  models: ModelMetrics[];
};

/** Anything that is not plainly human counts as positive for the AI question. */
export function isPositiveLabel(label: BenchLabel): boolean {
  return label === 'ai' || label === 'ai_engagement_bait';
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0] ?? 0;
  const index = (sorted.length - 1) * p;
  const lower = Math.floor(index);
  const upper = Math.ceil(index);
  const weight = index - lower;
  const a = sorted[lower] ?? 0;
  const b = sorted[upper] ?? a;
  return a + (b - a) * weight;
}

/**
 * Metrics for one model. `threshold` turns `noul` into a prediction; 0.5 is the
 * neutral cut used for the bench, not the extension's 0.7 confirm gate.
 */
export function metricsForModel(
  model: string,
  rows: BenchRow[],
  threshold = 0.5,
): ModelMetrics {
  const mine = rows.filter((row) => row.model === model);
  const answered = mine.filter((row) => typeof row.noul === 'number' && !row.error);
  const errors = mine.length - answered.length;

  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let unsureAnswered = 0;
  let brierSum = 0;
  let judged = 0;

  for (const row of answered) {
    const probability = row.noul ?? 0;
    if (row.label === 'unsure') {
      unsureAnswered += 1;
      continue;
    }
    judged += 1;
    const truth = isPositiveLabel(row.label);
    brierSum += (probability - (truth ? 1 : 0)) ** 2;
    const predicted = probability >= threshold;
    if (truth && predicted) tp += 1;
    else if (truth && !predicted) fn += 1;
    else if (!truth && predicted) fp += 1;
    else tn += 1;
  }

  const latencies = answered
    .map((row) => row.latencyMs ?? 0)
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const totalCostUsd = answered.reduce((sum, row) => sum + (row.costUsd ?? 0), 0);

  const safe = (numerator: number, denominator: number) => (denominator === 0 ? 0 : numerator / denominator);

  return {
    model,
    answered: answered.length,
    errors,
    judged,
    tp,
    fp,
    tn,
    fn,
    accuracy: safe(tp + tn, judged),
    precision: safe(tp, tp + fp),
    recall: safe(tp, tp + fn),
    falsePositiveRate: safe(fp, fp + tn),
    brier: safe(brierSum, judged),
    latencyP50Ms: percentile(latencies, 0.5),
    latencyP95Ms: percentile(latencies, 0.95),
    totalCostUsd,
    costPer1kUsd: answered.length === 0 ? 0 : (totalCostUsd / answered.length) * 1000,
    unsureAnswered,
  };
}

export function computeSummary(
  rows: BenchRow[],
  models: string[],
  threshold = 0.5,
): BenchSummary {
  return {
    threshold,
    rows: rows.length,
    models: models.map((model) => metricsForModel(model, rows, threshold)),
  };
}

/**
 * Ranking for a product that would rather miss a bot than accuse a person:
 * lowest false positive rate first, then accuracy, then cost.
 */
export function rankModels(models: ModelMetrics[]): ModelMetrics[] {
  return [...models].sort(
    (a, b) =>
      a.falsePositiveRate - b.falsePositiveRate ||
      b.accuracy - a.accuracy ||
      a.costPer1kUsd - b.costPer1kUsd,
  );
}
