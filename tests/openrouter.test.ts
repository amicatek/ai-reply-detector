import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkKey, decide, listModels, OpenRouterError } from '../src/shared/openrouter';

function mockFetch(status: number, body: unknown) {
  const fetchMock = vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('decide', () => {
  it('posts the model, state and questions to the alpha endpoint', async () => {
    const fetchMock = mockFetch(200, {
      model: 'typesafe/jev-1.14-20261014',
      answers: { is_ai_generated: { type: 'noul', noul: 0.77 } },
      usage: { cost: 0.00003 },
    });
    const response = await decide({
      apiKey: 'k',
      model: 'typesafe/jev-1.14',
      state: { post_text: 'hello' },
      questions: { is_ai_generated: { type: 'noul', instructions: 'Is it AI?' } },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://openrouter.ai/api/alpha/decisions');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe('typesafe/jev-1.14');
    expect(body.questions.is_ai_generated.type).toBe('noul');
    expect(response.model).toBe('typesafe/jev-1.14-20261014');
  });

  it('fails closed when the response has no answers', async () => {
    mockFetch(200, { model: 'x' });
    await expect(
      decide({ apiKey: 'k', model: 'x', state: {}, questions: {} }),
    ).rejects.toBeInstanceOf(OpenRouterError);
  });
});

describe('error mapping', () => {
  it('maps 401 to auth', async () => {
    mockFetch(401, { error: { message: 'invalid key' } });
    await expect(checkKey('bad')).rejects.toMatchObject({ kind: 'auth' });
  });

  it('maps 429 to rate_limit', async () => {
    mockFetch(429, { error: { message: 'slow down' } });
    await expect(checkKey('k')).rejects.toMatchObject({ kind: 'rate_limit' });
  });

  it('maps 402 to payment', async () => {
    mockFetch(402, { error: { message: 'no credit' } });
    await expect(checkKey('k')).rejects.toMatchObject({ kind: 'payment' });
  });

  it('maps an upstream provider refusal to its own kind', async () => {
    mockFetch(400, { error: { message: 'provider refused the input' } });
    await expect(checkKey('k')).rejects.toMatchObject({ kind: 'refusal' });
  });

  it('reports a network failure as network', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    }));
    await expect(checkKey('k')).rejects.toMatchObject({ kind: 'network' });
  });

  it('refuses to call without a key', async () => {
    await expect(checkKey('')).rejects.toMatchObject({ kind: 'missing_key' });
  });
});

describe('listModels', () => {
  it('sorts by price and keeps the canonical slug', async () => {
    mockFetch(200, {
      data: [
        { id: 'b/expensive', canonical_slug: 'b/expensive-2026', context_length: 8000, pricing: { prompt: '0.0000001', completion: '0' } },
        { id: 'a/free', canonical_slug: 'a/free-2026', context_length: 4000, pricing: { prompt: '0', completion: '0' } },
      ],
    });
    const models = await listModels('k');
    expect(models.map((m) => m.id)).toEqual(['a/free', 'b/expensive']);
    expect(models[1]?.canonicalSlug).toBe('b/expensive-2026');
  });

  it('fails closed on an empty catalog', async () => {
    mockFetch(200, { data: [] });
    await expect(listModels('k')).rejects.toMatchObject({ kind: 'bad_response' });
  });
});

describe('checkKey', () => {
  it('reads the remaining limit', async () => {
    mockFetch(200, { data: { label: 'sk-or-...abcd', limit: 10, limit_remaining: 6.94, limit_reset: 'monthly' } });
    await expect(checkKey('k')).resolves.toMatchObject({ limitUsd: 10, limitRemainingUsd: 6.94 });
  });
});
