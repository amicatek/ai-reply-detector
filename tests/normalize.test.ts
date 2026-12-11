import { describe, expect, it } from 'vitest';
import { cacheKeyFor, normalizeText, sha256Hex } from '../src/shared/normalize';

describe('normalizeText', () => {
  it('collapses runs of spaces and trims', () => {
    expect(normalizeText('  hello   world  ')).toBe('hello world');
  });

  it('keeps line breaks, because the emoji-list heuristic reads them', () => {
    expect(normalizeText('one\n\ntwo')).toBe('one\n\ntwo');
  });
});

describe('cacheKeyFor', () => {
  it('treats the same text with a different link as one entry', () => {
    const a = cacheKeyFor('great post https://t.co/aaa', 'm');
    const b = cacheKeyFor('Great post https://t.co/bbb', 'm');
    expect(a).toBe(b);
  });

  it('separates models, because a threshold does not move between them', () => {
    expect(cacheKeyFor('same text', 'model-a')).not.toBe(cacheKeyFor('same text', 'model-b'));
  });
});

describe('sha256Hex', () => {
  it('is stable and hex', async () => {
    const digest = await sha256Hex('hello');
    expect(digest).toBe('2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824');
  });
});
