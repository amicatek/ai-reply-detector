/**
 * Free, local pre-filter.
 *
 * This is not the detector. It is a cheap reason to skip an API call, so a
 * timeline full of ordinary human posts costs nothing. Any score above
 * `settings.localThreshold` goes to the decision model; the model decides.
 */

export type LocalSignal = {
  id: string;
  weight: number;
  detail: string;
};

export type LocalScore = {
  score: number;
  signals: LocalSignal[];
};

/** Phrases that show up far more often in model output than in typed posts. */
const LEXICON = [
  'delve',
  'dive in',
  "let's dive",
  'game changer',
  'game-changer',
  'unlock',
  'leverage',
  'seamless',
  'robust',
  'tapestry',
  'testament',
  'elevate',
  'in the ever-evolving',
  "in today's",
  'fast-paced',
  'crucial',
  'pivotal',
  'meticulous',
  'foster',
  'navigate the',
  'underscore',
  'at the end of the day',
  'a powerful reminder',
];

const BAIT =
  /(what do you think|thoughts\?|agree\?|drop a|comment below|let me know (your|what)|follow for more|who'?s with me)/i;

const CONTRAST = [
  /not just (?:a |an |the )?[^.,;!?]{2,40},? (?:it'?s|it is|but)/i,
  /it'?s not (?:about )?[^.,;!?]{2,40}\. ?it'?s/i,
  /isn'?t (?:just )?about [^.,;!?]{2,40},? it'?s/i,
];

function clamp(value: number, min = 0, max = 100): number {
  return Math.min(max, Math.max(min, value));
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function countMatches(text: string, pattern: RegExp): number {
  // Always rebuild the RegExp so a /g flag in the caller cannot carry state.
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`;
  const re = new RegExp(pattern.source, flags);
  return (text.match(re) ?? []).length;
}

/**
 * Score 0 to 100. Deterministic and dependency free, so it is cheap to run on
 * every node the timeline adds.
 */
export function scoreLocally(text: string): LocalScore {
  const signals: LocalSignal[] = [];
  const value = text.trim();

  if (value.length < 12) {
    return { score: 0, signals: [{ id: 'too-short', weight: 0, detail: 'under 12 characters' }] };
  }

  const emDashes = countMatches(value, /[—–]/);
  if (emDashes > 0) {
    signals.push({
      id: 'em-dash',
      weight: Math.min(emDashes * 10, 20),
      detail: `${emDashes} em or en dash`,
    });
  }

  for (const pattern of CONTRAST) {
    if (pattern.test(value)) {
      signals.push({ id: 'contrast-template', weight: 16, detail: '"not just X, it\'s Y" shape' });
      break;
    }
  }

  const lower = value.toLowerCase();
  const hits = LEXICON.filter((phrase) => lower.includes(phrase));
  if (hits.length > 0) {
    signals.push({
      id: 'llm-lexicon',
      weight: Math.min(hits.length * 8, 32),
      detail: hits.slice(0, 4).join(', '),
    });
  }

  const listLines = value.split('\n').filter((line) => /^\s*(?:[-•*]|\p{Extended_Pictographic})/u.test(line));
  if (listLines.length >= 3) {
    signals.push({
      id: 'emoji-list',
      weight: 12,
      detail: `${listLines.length} bullet or emoji lines`,
    });
  }

  const hashtags = countMatches(value, /#\w+/);
  if (hashtags >= 5) {
    signals.push({ id: 'hashtag-pile', weight: 10, detail: `${hashtags} hashtags` });
  }

  const sentences = splitSentences(value);
  if (sentences.length >= 4) {
    const lengths = sentences.map((s) => s.length);
    const mean = lengths.reduce((a, b) => a + b, 0) / lengths.length;
    const variance = lengths.reduce((a, b) => a + (b - mean) ** 2, 0) / lengths.length;
    const cv = mean > 0 ? Math.sqrt(variance) / mean : 1;
    if (cv < 0.25) {
      signals.push({ id: 'uniform-sentences', weight: 12, detail: `sentence length CV ${cv.toFixed(2)}` });
    }
  }

  if (BAIT.test(value)) {
    signals.push({ id: 'engagement-bait', weight: 8, detail: 'reply-farming phrase' });
  }

  const score = clamp(signals.reduce((sum, s) => sum + s.weight, 0));
  return { score, signals };
}
