import { describe, expect, it } from 'vitest';
import { AI_CONFIRM, AI_DENY, decideVerdict, readChoice, readNoul } from '../src/shared/gate';
import type { Answer } from '../src/shared/types';

const noul = (p: number) => ({ type: 'noul' as const, noul: p });
const choice = (c: string) => ({ type: 'choice' as const, choice: c, confidence: 0.4 });

describe('decideVerdict', () => {
  it('confirms above the gate', () => {
    expect(decideVerdict({ isAiGenerated: noul(0.92) })).toBe('ai');
  });

  it('reads the band between the thresholds as unsure, not as a yes', () => {
    expect(decideVerdict({ isAiGenerated: noul(0.5) })).toBe('unsure');
  });

  it('denies at or below the deny threshold', () => {
    expect(decideVerdict({ isAiGenerated: noul(AI_DENY) })).toBe('human');
    expect(decideVerdict({ isAiGenerated: noul(0.02) })).toBe('human');
  });

  it('separates engagement bait from plain generated text', () => {
    expect(decideVerdict({ isAiGenerated: noul(0.88), authorship: choice('ai_engagement_bait') })).toBe('ai_bait');
    expect(decideVerdict({ isAiGenerated: noul(0.88), authorship: choice('ai_generated') })).toBe('ai');
  });

  it('lets the noul win when the choice disagrees with it', () => {
    expect(decideVerdict({ isAiGenerated: noul(0.8), authorship: choice('human') })).toBe('ai');
  });

  it('honours a user threshold', () => {
    expect(decideVerdict({ isAiGenerated: noul(0.62), aiThreshold: 0.6 })).toBe('ai');
    expect(decideVerdict({ isAiGenerated: noul(0.62) })).toBe('unsure');
  });

  it('keeps the confirm gate at a named constant', () => {
    expect(AI_CONFIRM).toBeGreaterThan(0.5);
    expect(AI_DENY).toBeLessThan(AI_CONFIRM);
  });
});

describe('answer readers', () => {
  it('rejects a missing answer instead of defaulting it', () => {
    expect(() => readNoul({}, 'is_ai_generated')).toThrow(/noul/);
  });

  it('rejects an answer of the wrong type', () => {
    const answers: Record<string, Answer> = { is_ai_generated: choice('ai_generated') };
    expect(() => readNoul(answers, 'is_ai_generated')).toThrow(/noul/);
  });

  it('returns undefined for an optional answer that is absent', () => {
    expect(readChoice({}, 'authorship')).toBeUndefined();
  });
});
