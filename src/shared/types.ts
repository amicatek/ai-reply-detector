/**
 * Types shared by the service worker, the content script and the popup.
 */

export type NoulAnswer = { type: 'noul'; noul: number };

export type ChoiceAnswer = {
  type: 'choice';
  choice: string;
  probabilities?: Record<string, number>;
  confidence?: number;
};

export type ScoreAnswer = {
  type: 'score';
  score: number;
  legend?: Record<string, string>;
  probabilities?: Record<string, number>;
  confidence?: number;
};

export type Answer = NoulAnswer | ChoiceAnswer | ScoreAnswer;

export type DecisionUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cost?: number;
};

export type DecisionResponse = {
  id?: string;
  model: string;
  provider?: string;
  answers: Record<string, Answer>;
  usage?: DecisionUsage;
};

/** One entry of `GET /api/v1/models?output_modalities=decisions`. */
export type DecisionModel = {
  id: string;
  canonicalSlug: string;
  name: string;
  contextLength: number;
  promptPricePerToken: number;
  completionPricePerToken: number;
  supportsImages: boolean;
  created: number;
};

export type KeyInfo = {
  label: string;
  limitUsd: number | null;
  limitRemainingUsd: number | null;
  usageUsd: number | null;
  limitReset: string | null;
};

/** Outcome the badge shows. It is a product decision, not a model output. */
export type Verdict = 'ai' | 'ai_bait' | 'unsure' | 'human';

export type Classification = {
  verdict: Verdict;
  /** Probability that the text was written by a generative model, 0 to 1. */
  aiProbability: number;
  /** The `choice` answer, when the requesting view needs it. */
  authorship?: string;
  authorshipConfidence?: number;
  /** Model-reported strength of the AI signal, 0 to 2. */
  signalStrength?: number;
  /** Exact model build that answered, as returned by the API. */
  model: string;
  provider?: string;
  costUsd: number;
  latencyMs: number;
  cached: boolean;
};

export type UsageTotals = {
  calls: number;
  costUsd: number;
  lastCallAt: number | null;
};

export type Settings = {
  model: string;
  enabled: boolean;
  detectPosts: boolean;
  detectReplies: boolean;
  /** Explicit opt-in: nothing is sent to OpenRouter until this is true. */
  consentToSendText: boolean;
  /** Local pre-filter threshold, 0 to 100. Below it, no API call is made. */
  localThreshold: number;
  /** Minimum `noul` probability to call something AI. */
  aiThreshold: number;
  /** Show the "unsure" badge for probabilities between the bands. */
  showUnsure: boolean;
  /** Lowercased handles without the leading @. */
  mutedAccounts: string[];
  /** Hard cap on API calls per minute, so a busy timeline cannot burn a key. */
  maxCallsPerMinute: number;
};

export type PostKind = 'post' | 'reply';

export type ExtractedPost = {
  /** Stable id built from the status link, or a content hash when no link exists. */
  id: string;
  handle: string;
  text: string;
  /** Text of the post being replied to, when this is a reply. */
  parentText: string;
  kind: PostKind;
  hasMedia: boolean;
};
