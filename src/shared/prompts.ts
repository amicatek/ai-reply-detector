import type { ExtractedPost } from './types';

/**
 * One source of truth for what we ask the model.
 *
 * Design notes, from `references/question-design.md` in the official
 * OpenRouter skill:
 * - `is_ai_generated` is the question the badge depends on, so it is a `noul`.
 * - `authorship` is a `choice` because the options are mutually exclusive, and
 *   it carries `unknown` instead of a second `noul`.
 * - `ai_signal_strength` is a `score` with three levels that each stand alone.
 * - The keys are for code only; the model never sees them.
 */
export type Questions = Record<string, unknown>;

export const QUESTIONS: Questions = {
  is_ai_generated: {
    type: 'noul',
    instructions:
      'Was `post_text` written by a generative AI model rather than typed by a person?',
    criteria: {
      true: 'The wording reads as model output: uniform sentence rhythm, stock celebratory or explanatory phrasing, emoji used as punctuation, no detail that a person would bother to add.',
      false:
        'The wording carries a specific human detail, an idiosyncratic turn of phrase, a typo kept in, or a personal reference that a model would not invent.',
    },
  },
  authorship: {
    type: 'choice',
    instructions: 'Who most likely wrote `post_text`?',
    criteria: {
      human: 'Typed by a person, including informal, angry or sloppy writing.',
      ai_generated: 'Produced by a generative model, whether or not lightly edited afterward.',
      ai_engagement_bait:
        'Produced or shaped to farm replies and follows: a question engineered for replies, a contrarian hook, or a template prompt.',
      unknown: 'Too short or too generic to tell.',
    },
  },
  ai_signal_strength: {
    type: 'score',
    instructions: 'How strong is the evidence that `post_text` came from a generative model?',
    criteria: [
      'A human wrote it, or nothing in the text points to a model',
      'Mixed: some templated phrasing, could be either',
      'Clear model output: stock structure and stock phrasing',
    ],
  },
};

/**
 * State carries only what the questions read: the text, who wrote it, and the
 * parent text for replies, which is the strongest signal we have for a reply.
 */
export function buildState(post: ExtractedPost): Record<string, unknown> {
  const state: Record<string, unknown> = {
    post_text: post.text,
    author_handle: post.handle,
    post_kind: post.kind === 'reply' ? 'reply to another post' : 'top-level post',
  };
  if (post.kind === 'reply' && post.parentText) {
    state.parent_post_text = post.parentText;
    state.note =
      '`parent_post_text` is the post that `post_text` answers. The reply was written after it, by a different account.';
  }
  return state;
}
