import { decideVerdict, readChoice, readNoul, readScore } from '../shared/gate';
import { cacheKeyFor, sha256Hex } from '../shared/normalize';
import { checkKey, decide, listModels, OpenRouterError } from '../shared/openrouter';
import { buildState, QUESTIONS } from '../shared/prompts';
import { loadApiKey, loadSettings, saveSettings, USAGE_KEY } from '../shared/settings';
import type { Classification, ExtractedPost, UsageTotals } from '../shared/types';
import type { Request, ResponseFor } from '../shared/messages';

/**
 * Service worker. It owns the API key, the cache, the rate limit and the cost
 * meter; the content script only asks for a verdict.
 */

const CACHE_PREFIX = 'cache:';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_MAX_ENTRIES = 400;

type CacheEntry = { classification: Classification; savedAt: number };

async function getUsage(): Promise<UsageTotals> {
  const stored = await chrome.storage.local.get(USAGE_KEY);
  const usage = stored?.[USAGE_KEY] as UsageTotals | undefined;
  return usage ?? { calls: 0, costUsd: 0, lastCallAt: null };
}

async function recordUsage(costUsd: number): Promise<void> {
  const usage = await getUsage();
  await chrome.storage.local.set({
    [USAGE_KEY]: {
      calls: usage.calls + 1,
      costUsd: usage.costUsd + costUsd,
      lastCallAt: Date.now(),
    } satisfies UsageTotals,
  });
}

/**
 * Per-minute cap. A scrolling timeline can add a hundred nodes at once, and an
 * uncapped loop is how a user burns a key in a minute.
 */
async function takeRateLimitSlot(maxPerMinute: number): Promise<boolean> {
  const bucketKey = 'rateBucket';
  const now = Date.now();
  const stored = await chrome.storage.local.get(bucketKey);
  const bucket = (stored?.[bucketKey] as { startedAt: number; count: number } | undefined) ?? {
    startedAt: now,
    count: 0,
  };
  if (now - bucket.startedAt > 60_000) {
    await chrome.storage.local.set({ [bucketKey]: { startedAt: now, count: 1 } });
    return true;
  }
  if (bucket.count >= maxPerMinute) return false;
  await chrome.storage.local.set({ [bucketKey]: { startedAt: bucket.startedAt, count: bucket.count + 1 } });
  return true;
}

async function readCache(key: string): Promise<Classification | null> {
  const stored = await chrome.storage.local.get(key);
  const entry = stored?.[key] as CacheEntry | undefined;
  if (!entry) return null;
  if (Date.now() - entry.savedAt > CACHE_TTL_MS) {
    await chrome.storage.local.remove(key);
    return null;
  }
  return { ...entry.classification, cached: true };
}

async function writeCache(key: string, classification: Classification): Promise<void> {
  const all = await chrome.storage.local.get(null);
  const existing = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
  if (existing.length >= CACHE_MAX_ENTRIES) {
    // Oldest first, so the cache stays bounded without a database.
    const oldest = existing
      .map((k) => ({ k, savedAt: (all[k] as CacheEntry | undefined)?.savedAt ?? 0 }))
      .sort((a, b) => a.savedAt - b.savedAt)
      .slice(0, Math.max(1, Math.ceil(existing.length / 4)));
    await chrome.storage.local.remove(oldest.map((o) => o.k));
  }
  await chrome.storage.local.set({ [key]: { classification, savedAt: Date.now() } satisfies CacheEntry });
}

async function classifyPost(post: ExtractedPost): Promise<Classification> {
  const settings = await loadSettings();
  const apiKey = await loadApiKey();
  if (!apiKey) {
    throw new OpenRouterError('missing_key', 'Save an OpenRouter API key in the extension first.');
  }

  const cacheKey = `${CACHE_PREFIX}${await sha256Hex(cacheKeyFor(post.text, settings.model))}`;
  const cached = await readCache(cacheKey);
  if (cached) return cached;

  if (!(await takeRateLimitSlot(settings.maxCallsPerMinute))) {
    throw new OpenRouterError(
      'rate_limit',
      `Local cap reached: ${settings.maxCallsPerMinute} calls per minute. Raise it in the settings or wait a minute.`,
    );
  }

  const startedAt = Date.now();
  const response = await decide({
    apiKey,
    model: settings.model,
    state: buildState(post) as Record<string, unknown>,
    questions: QUESTIONS,
    sessionId: 'ai-reply-detector',
  });
  const latencyMs = Date.now() - startedAt;

  const isAi = readNoul(response.answers, 'is_ai_generated');
  const authorship = readChoice(response.answers, 'authorship');
  const strength = readScore(response.answers, 'ai_signal_strength');
  const verdict = decideVerdict({ isAiGenerated: isAi, authorship, signalStrength: strength, aiThreshold: settings.aiThreshold });

  const classification: Classification = {
    verdict,
    aiProbability: isAi.noul,
    model: response.model,
    costUsd: response.usage?.cost ?? 0,
    latencyMs,
    cached: false,
  };
  if (authorship) {
    classification.authorship = authorship.choice;
    if (typeof authorship.confidence === 'number') classification.authorshipConfidence = authorship.confidence;
  }
  if (strength) classification.signalStrength = strength.score;
  if (response.provider) classification.provider = response.provider;

  await writeCache(cacheKey, classification);
  await recordUsage(classification.costUsd);
  return classification;
}

function failure(error: unknown): { ok: false; kind: string; message: string } {
  if (error instanceof OpenRouterError) {
    return { ok: false, kind: error.kind, message: error.message };
  }
  return { ok: false, kind: 'unknown', message: (error as Error)?.message ?? 'Unexpected error.' };
}

async function handle<T extends Request>(request: T): Promise<ResponseFor<T>> {
  switch (request.type) {
    case 'classify': {
      try {
        return { ok: true, classification: await classifyPost(request.post) } as ResponseFor<T>;
      } catch (error) {
        return failure(error) as ResponseFor<T>;
      }
    }
    case 'listModels': {
      try {
        const apiKey = await loadApiKey();
        return { ok: true, models: await listModels(apiKey) } as ResponseFor<T>;
      } catch (error) {
        return failure(error) as ResponseFor<T>;
      }
    }
    case 'testKey': {
      try {
        const apiKey = await loadApiKey();
        return { ok: true, key: await checkKey(apiKey) } as ResponseFor<T>;
      } catch (error) {
        return failure(error) as ResponseFor<T>;
      }
    }
    case 'getUsage':
      return { ok: true, usage: await getUsage() } as ResponseFor<T>;
    case 'resetUsage':
      await chrome.storage.local.set({ [USAGE_KEY]: { calls: 0, costUsd: 0, lastCallAt: null } });
      return { ok: true } as ResponseFor<T>;
    case 'clearCache': {
      const all = await chrome.storage.local.get(null);
      const keys = Object.keys(all).filter((k) => k.startsWith(CACHE_PREFIX));
      if (keys.length > 0) await chrome.storage.local.remove(keys);
      return { ok: true, removed: keys.length } as ResponseFor<T>;
    }
    default:
      return failure(new Error('Unknown request.')) as ResponseFor<T>;
  }
}

chrome.runtime.onMessage.addListener((request: Request, _sender, sendResponse) => {
  handle(request)
    .then(sendResponse)
    .catch((error) => sendResponse(failure(error)));
  return true; // keep the channel open for the async response
});

chrome.runtime.onInstalled.addListener(async () => {
  const settings = await loadSettings();
  await saveSettings(settings);
});
