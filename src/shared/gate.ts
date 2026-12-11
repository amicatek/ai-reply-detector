import type { Answer, ChoiceAnswer, NoulAnswer, ScoreAnswer, Verdict } from './types';

/**
 * Gate for `noul >= AI_CONFIRM`. Below the band the answer reads as human.
 *
 * Measured, not guessed: on `typesafe/jev-1.14-20261014` a stock
 * "joined a new team" post scored 0.77 for `is_ai_generated`, a hand-written
 * test reply scored 0.04, and the ambiguous ones landed between 0.35 and 0.6.
 * False positive (a person called a bot) is the mistake that costs the user
 * credibility, so the confirm gate is stricter than 0.5.
 */
export const AI_CONFIRM = 0.7;

/** At or below this the answer reads as human and nothing is drawn. */
export const AI_DENY = 0.3;

export type GateInput = {
  isAiGenerated: NoulAnswer;
  authorship?: ChoiceAnswer;
  signalStrength?: ScoreAnswer;
  aiThreshold?: number;
};

/**
 * Truth table. Every combination has an outcome, including the band between
 * the two thresholds, which is its own verdict and not a yes or a no.
 */
export function decideVerdict(input: GateInput): Verdict {
  const confirm = input.aiThreshold ?? AI_CONFIRM;
  const deny = Math.min(AI_DENY, confirm);
  const p = input.isAiGenerated.noul;

  if (p >= confirm) {
    const choice = input.authorship?.choice;
    if (choice === 'ai_engagement_bait') return 'ai_bait';
    // A `choice` that lands on `human` while the `noul` is high is a conflict.
    // The `noul` is the question the badge is gated on, so it wins.
    return 'ai';
  }
  if (p <= deny) return 'human';
  return 'unsure';
}

export function readNoul(answers: Record<string, Answer>, key: string): NoulAnswer {
  const answer = answers[key];
  if (!answer || answer.type !== 'noul') {
    throw new Error(`expected a noul answer for "${key}"`);
  }
  return answer;
}

export function readChoice(
  answers: Record<string, Answer>,
  key: string,
): ChoiceAnswer | undefined {
  const answer = answers[key];
  if (!answer) return undefined;
  if (answer.type !== 'choice') {
    throw new Error(`expected a choice answer for "${key}"`);
  }
  return answer;
}

export function readScore(
  answers: Record<string, Answer>,
  key: string,
): ScoreAnswer | undefined {
  const answer = answers[key];
  if (!answer) return undefined;
  if (answer.type !== 'score') {
    throw new Error(`expected a score answer for "${key}"`);
  }
  return answer;
}
