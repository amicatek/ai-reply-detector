import { describe, expect, it } from 'vitest';
import { computeSummary, isPositiveLabel, metricsForModel, rankModels } from '../src/shared/metrics';
import type { BenchRow } from '../src/shared/metrics';

const row = (id: string, label: BenchRow['label'], noul?: number, extra: Partial<BenchRow> = {}): BenchRow => ({
  id,
  model: 'm',
  label,
  ...(typeof noul === 'number' ? { noul } : {}),
  ...extra,
});

describe('isPositiveLabel', () => {
  it('treats bait as AI for the binary question', () => {
    expect(isPositiveLabel('ai')).toBe(true);
    expect(isPositiveLabel('ai_engagement_bait')).toBe(true);
    expect(isPositiveLabel('human')).toBe(false);
    expect(isPositiveLabel('unsure')).toBe(false);
  });
});

describe('metricsForModel', () => {
  it('counts a clean split', () => {
    const metrics = metricsForModel('m', [
      row('1', 'ai', 0.9),
      row('2', 'ai', 0.8),
      row('3', 'human', 0.1),
      row('4', 'human', 0.2),
    ]);
    expect(metrics).toMatchObject({ tp: 2, fp: 0, tn: 2, fn: 0, accuracy: 1, falsePositiveRate: 0 });
  });

  it('separates the two mistakes', () => {
    const metrics = metricsForModel('m', [
      row('1', 'ai', 0.9),
      row('2', 'ai', 0.2), // false negative
      row('3', 'human', 0.8), // false positive
      row('4', 'human', 0.1),
    ]);
    expect(metrics.tp).toBe(1);
    expect(metrics.fn).toBe(1);
    expect(metrics.fp).toBe(1);
    expect(metrics.tn).toBe(1);
    expect(metrics.precision).toBe(0.5);
    expect(metrics.recall).toBe(0.5);
    expect(metrics.falsePositiveRate).toBe(0.5);
  });

  it('keeps unsure out of the judged count and reports it apart', () => {
    const metrics = metricsForModel('m', [row('1', 'ai', 0.9), row('2', 'unsure', 0.8)]);
    expect(metrics.judged).toBe(1);
    expect(metrics.unsureAnswered).toBe(1);
    expect(metrics.accuracy).toBe(1);
  });

  it('counts a failed call as an error, not as a zero', () => {
    const metrics = metricsForModel('m', [row('1', 'ai', 0.9), row('2', 'ai', undefined, { error: 'refusal' })]);
    expect(metrics.answered).toBe(1);
    expect(metrics.errors).toBe(1);
    expect(metrics.judged).toBe(1);
  });

  it('computes the Brier score against the label, not the threshold', () => {
    const metrics = metricsForModel('m', [row('1', 'ai', 0.9), row('2', 'human', 0.9)]);
    // (0.9-1)^2 + (0.9-0)^2 = 0.01 + 0.81, over two rows
    expect(metrics.brier).toBeCloseTo(0.41, 5);
  });

  it('reports p50 and p95 latency', () => {
    const metrics = metricsForModel('m', [
      row('1', 'ai', 0.9, { latencyMs: 100 }),
      row('2', 'ai', 0.9, { latencyMs: 200 }),
      row('3', 'human', 0.1, { latencyMs: 300 }),
      row('4', 'human', 0.1, { latencyMs: 400 }),
    ]);
    expect(metrics.latencyP50Ms).toBe(250);
    expect(metrics.latencyP95Ms).toBeCloseTo(385, 0);
  });

  it('scales the measured cost to a thousand calls', () => {
    const rows = Array.from({ length: 10 }, (_, i) => row(`r${i}`, 'ai', 0.9, { costUsd: 0.00003 }));
    expect(metricsForModel('m', rows).costPer1kUsd).toBeCloseTo(0.03, 6);
  });

  it('does not divide by zero on an empty model', () => {
    const metrics = metricsForModel('m', []);
    expect(metrics).toMatchObject({ answered: 0, judged: 0, accuracy: 0, costPer1kUsd: 0 });
  });
});

describe('rankModels', () => {
  it('puts the lowest false positive rate first, then accuracy, then cost', () => {
    const rows: BenchRow[] = [
      { id: '1', model: 'risky', label: 'ai', noul: 0.9 },
      { id: '2', model: 'risky', label: 'human', noul: 0.8 },
      { id: '3', model: 'safe', label: 'ai', noul: 0.9 },
      { id: '4', model: 'safe', label: 'human', noul: 0.1 },
    ];
    const summary = computeSummary(rows, ['risky', 'safe']);
    const ranked = rankModels(summary.models);
    expect(ranked.map((m) => m.model)).toEqual(['safe', 'risky']);
    expect(ranked[0]?.accuracy).toBe(1);
    expect(ranked[1]?.falsePositiveRate).toBe(1);
  });
});
