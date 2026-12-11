import type { DecisionModel, DecisionResponse, KeyInfo } from './types';

/**
 * Thin client for the two OpenRouter endpoints the extension uses.
 *
 * The Decisions API answers with probabilities, not text, and it is alpha:
 * `decisionsEndpoint` lives in one place so a path change is one edit.
 */
export const OPENROUTER_ORIGIN = 'https://openrouter.ai';
export const DECISIONS_PATH = '/api/alpha/decisions';
export const MODELS_PATH = '/api/v1/models?output_modalities=decisions';
export const KEY_PATH = '/api/v1/key';

export type OpenRouterErrorKind =
  | 'missing_key'
  | 'auth'
  | 'rate_limit'
  | 'payment'
  | 'refusal'
  | 'bad_request'
  | 'network'
  | 'bad_response';

export class OpenRouterError extends Error {
  readonly kind: OpenRouterErrorKind;
  readonly status: number;

  constructor(kind: OpenRouterErrorKind, message: string, status = 0) {
    super(message);
    this.name = 'OpenRouterError';
    this.kind = kind;
    this.status = status;
  }
}

function classifyStatus(status: number, detail: string): OpenRouterError {
  if (status === 401 || status === 403) {
    return new OpenRouterError('auth', `The API key was rejected (${status}). ${detail}`, status);
  }
  if (status === 402) {
    return new OpenRouterError('payment', `OpenRouter reports no credit for this key (402). ${detail}`, status);
  }
  if (status === 429) {
    return new OpenRouterError('rate_limit', `Rate limited (429). ${detail}`, status);
  }
  // Provider refusals arrive as 4xx bodies with an `error` object that names
  // the upstream provider. They are not our bug and retrying the same text
  // usually fails again, so they get their own kind.
  if (status >= 400 && status < 500) {
    return new OpenRouterError('refusal', `The request was refused (${status}). ${detail}`, status);
  }
  return new OpenRouterError('network', `OpenRouter returned ${status}. ${detail}`, status);
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string } | string;
      message?: string;
    };
    if (typeof body.error === 'string') return body.error;
    if (body.error && typeof body.error === 'object' && body.error.message) return body.error.message;
    if (body.message) return body.message;
  } catch {
    /* a non-JSON error body carries nothing worth quoting */
  }
  return '';
}

async function request(
  apiKey: string,
  path: string,
  init: { method?: string; body?: unknown } = {},
): Promise<unknown> {
  if (!apiKey) {
    throw new OpenRouterError('missing_key', 'No OpenRouter API key is saved in this browser.');
  }
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_ORIGIN}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
    });
  } catch (error) {
    throw new OpenRouterError(
      'network',
      `Could not reach OpenRouter. Check the connection. (${(error as Error).message})`,
    );
  }

  if (!response.ok) {
    throw classifyStatus(response.status, await readErrorDetail(response));
  }
  try {
    return await response.json();
  } catch {
    throw new OpenRouterError('bad_response', 'OpenRouter returned a body that is not JSON.');
  }
}

/** `/api/v1/key` is the "test key" button: it never spends credit. */
export async function checkKey(apiKey: string): Promise<KeyInfo> {
  const body = (await request(apiKey, KEY_PATH)) as {
    data?: {
      label?: string;
      limit?: number | null;
      limit_remaining?: number | null;
      usage?: number | null;
      limit_reset?: string | null;
    };
  };
  const data = body.data;
  if (!data) throw new OpenRouterError('bad_response', 'The key endpoint returned no data.');
  return {
    label: data.label ?? '',
    limitUsd: data.limit ?? null,
    limitRemainingUsd: data.limit_remaining ?? null,
    usageUsd: data.usage ?? null,
    limitReset: data.limit_reset ?? null,
  };
}

type RawModel = {
  id?: string;
  canonical_slug?: string;
  name?: string;
  context_length?: number;
  created?: number;
  architecture?: { input_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string };
};

/** Live catalog. Never hardcode the list: models come and go. */
export async function listModels(apiKey: string): Promise<DecisionModel[]> {
  const body = (await request(apiKey, MODELS_PATH)) as { data?: RawModel[] };
  const rows = body.data ?? [];
  if (!Array.isArray(rows) || rows.length === 0) {
    throw new OpenRouterError('bad_response', 'The model catalog came back empty.');
  }
  return rows
    .filter((row): row is RawModel & { id: string } => typeof row.id === 'string')
    .map((row) => ({
      id: row.id,
      canonicalSlug: row.canonical_slug ?? row.id,
      name: row.name ?? row.id,
      contextLength: row.context_length ?? 0,
      promptPricePerToken: Number(row.pricing?.prompt ?? 0),
      completionPricePerToken: Number(row.pricing?.completion ?? 0),
      supportsImages: (row.architecture?.input_modalities ?? []).includes('image'),
      created: row.created ?? 0,
    }))
    .sort((a, b) => a.promptPricePerToken - b.promptPricePerToken || a.name.localeCompare(b.name));
}

export type DecideInput = {
  apiKey: string;
  model: string;
  state: unknown;
  questions: Record<string, unknown>;
  /** Optional: groups calls in the OpenRouter dashboard. */
  sessionId?: string;
};

export async function decide({ apiKey, model, state, questions, sessionId }: DecideInput): Promise<DecisionResponse> {
  const payload: Record<string, unknown> = { model, state, questions };
  if (sessionId) payload.session_id = sessionId;
  const body = (await request(apiKey, DECISIONS_PATH, { method: 'POST', body: payload })) as DecisionResponse;
  if (!body || typeof body.model !== 'string' || !body.answers) {
    throw new OpenRouterError('bad_response', 'The decisions endpoint returned no answers.');
  }
  return body;
}
