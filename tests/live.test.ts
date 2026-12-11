import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { checkKey, decide } from '../src/shared/openrouter';
import { decideVerdict, readChoice, readNoul } from '../src/shared/gate';
import { buildState, QUESTIONS } from '../src/shared/prompts';
import type { ExtractedPost } from '../src/shared/types';

/**
 * The one test that talks to the real API and costs real credit.
 *
 * Skipped unless OPENROUTER_API_KEY is set, so `npm test` stays free:
 *   OPENROUTER_API_KEY=... npx vitest run tests/live.test.ts
 *
 * It writes docs/evidence/live-run.json, which is what the delivery quotes.
 */
const apiKey = process.env.OPENROUTER_API_KEY ?? '';
const model = process.env.ARD_MODEL ?? 'typesafe/jev-1.14';

const fixtures: ExtractedPost[] = [
  {
    id: 'live-human',
    handle: 'someone',
    kind: 'post',
    parentText: '',
    hasMedia: false,
    text:
      'missed the bus twice today, then found a bakery that sells the good cheese. net positive.',
  },
  {
    id: 'live-model',
    handle: 'growthguru',
    kind: 'post',
    parentText: '',
    hasMedia: false,
    text:
      "In today's fast-paced world, growth isn't just about tactics — it's about clarity. " +
      'Leaders must delve into the data, unlock leverage and foster a seamless culture.',
  },
  {
    id: 'live-reply',
    handle: 'helpfulbot',
    kind: 'reply',
    parentText: 'I was laid off last week and I am not sure what to do next.',
    hasMedia: false,
    text:
      'Sorry to hear that. It is a powerful reminder that resilience is built in moments like these. ' +
      'Here are three steps to unlock your next chapter — and it starts with clarity.',
  },
];

describe.skipIf(!apiKey)('live OpenRouter decisions run', () => {
  it('answers the three fixtures and records model, cost and latency', async () => {
    const key = await checkKey(apiKey);
    const rows = [];

    for (const fixture of fixtures) {
      const startedAt = Date.now();
      const response = await decide({
        apiKey,
        model,
        state: buildState(fixture),
        questions: QUESTIONS,
        sessionId: 'ai-reply-detector-live-check',
      });
      const latencyMs = Date.now() - startedAt;
      const isAi = readNoul(response.answers, 'is_ai_generated');
      const authorship = readChoice(response.answers, 'authorship');
      const verdict = decideVerdict({ isAiGenerated: isAi, authorship });
      rows.push({
        id: fixture.id,
        kind: fixture.kind,
        text: fixture.text,
        model: response.model,
        provider: response.provider ?? '',
        aiProbability: isAi.noul,
        authorship: authorship?.choice ?? '',
        authorshipConfidence: authorship?.confidence ?? null,
        verdict,
        costUsd: response.usage?.cost ?? 0,
        inputTokens: response.usage?.input_tokens ?? 0,
        latencyMs,
      });
      expect(typeof isAi.noul).toBe('number');
      expect(isAi.noul).toBeGreaterThanOrEqual(0);
      expect(isAi.noul).toBeLessThanOrEqual(1);
    }

    const human = rows.find((r) => r.id === 'live-human');
    const modelRow = rows.find((r) => r.id === 'live-model');
    // Ordering, not an absolute claim: this is the property the badge relies on.
    expect(modelRow!.aiProbability).toBeGreaterThan(human!.aiProbability);

    const evidence = {
      ranAt: new Date().toISOString(),
      model,
      key: { limitUsd: key.limitUsd, remainingUsd: key.limitRemainingUsd },
      totalCostUsd: rows.reduce((sum, row) => sum + row.costUsd, 0),
      rows,
    };
    mkdirSync('docs/evidence', { recursive: true });
    writeFileSync('docs/evidence/live-run.json', `${JSON.stringify(evidence, null, 2)}\n`);
    expect(evidence.rows).toHaveLength(fixtures.length);
  }, 120_000);
});
