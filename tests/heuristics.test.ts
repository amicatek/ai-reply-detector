import { describe, expect, it } from 'vitest';
import { scoreLocally } from '../src/shared/heuristics';

const HUMAN = 'fixed the sink. took two trips to the hardware store because I bought the wrong washer, again';
const MODELISH =
  "In today's fast-paced world, growth isn't just about tactics — it's about clarity.\n" +
  'Leaders must delve into the data, unlock leverage and foster a seamless culture.\n' +
  'It is a powerful reminder that the landscape keeps moving.\n' +
  'The teams that navigate the shift will elevate the rest.';

describe('scoreLocally', () => {
  it('leaves an ordinary human post under the default threshold', () => {
    const result = scoreLocally(HUMAN);
    expect(result.score).toBeLessThan(30);
  });

  it('pushes model-shaped text over the default threshold', () => {
    const result = scoreLocally(MODELISH);
    expect(result.score).toBeGreaterThanOrEqual(30);
  });

  it('names the signals it used', () => {
    const result = scoreLocally(MODELISH);
    const ids = result.signals.map((s) => s.id);
    expect(ids).toContain('em-dash');
    expect(ids).toContain('llm-lexicon');
  });

  it('returns zero for a text too short to judge', () => {
    expect(scoreLocally('lol').score).toBe(0);
  });

  it('never retires a /g regex between calls', () => {
    const a = scoreLocally(MODELISH).score;
    const b = scoreLocally(MODELISH).score;
    expect(a).toBe(b);
  });

  it('caps the score at 100', () => {
    const wall = '— '.repeat(40) + "let's dive in #a #b #c #d #e #f";
    expect(scoreLocally(wall).score).toBeLessThanOrEqual(100);
  });
});
