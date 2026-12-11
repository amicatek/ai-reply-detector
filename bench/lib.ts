/**
 * Node entry for the bench. It re-exports the production modules so the bench
 * measures the code the extension actually ships, not a copy of it.
 */
export { decide, listModels, checkKey, OpenRouterError } from '../src/shared/openrouter';
export { QUESTIONS, buildState } from '../src/shared/prompts';
export { readNoul, readChoice, readScore } from '../src/shared/gate';
export { computeSummary, rankModels, metricsForModel } from '../src/shared/metrics';
export type { BenchRow, ModelMetrics } from '../src/shared/metrics';
