import { normalizeText } from '../shared/normalize';
import type { ExtractedPost } from '../shared/types';

/** Where X keeps the pieces of one post. Kept in one place: the DOM changes. */
const SELECTORS = {
  tweet: 'article[data-testid="tweet"]',
  text: '[data-testid="tweetText"]',
  userName: '[data-testid="User-Name"]',
  media: '[data-testid="tweetPhoto"], [data-testid="videoPlayer"], [data-testid="card.wrapper"]',
  actionBar: '[role="group"]',
};

export function isTweetArticle(node: Element): boolean {
  return node.matches(SELECTORS.tweet);
}

function textOf(root: Element): string {
  const node = root.querySelector(SELECTORS.text);
  if (!node) return '';
  // `innerText` keeps line breaks, which the emoji-list heuristic needs.
  const raw = (node as HTMLElement).innerText ?? node.textContent ?? '';
  return normalizeText(raw);
}

function handleOf(root: Element): string {
  const link = root.querySelector(`${SELECTORS.userName} a[href^="/"]`);
  const href = link?.getAttribute('href') ?? '';
  return href.replace(/^\//, '').split('/')[0]?.toLowerCase() ?? '';
}

function statusIdOf(root: Element): string {
  const link = root.querySelector('a[href*="/status/"]');
  const href = link?.getAttribute('href') ?? '';
  const match = href.match(/status\/(\d+)/);
  return match?.[1] ?? '';
}

function isReply(root: Element): boolean {
  // X prints "Replying to @name" right above the text of a reply.
  const candidates = Array.from(root.querySelectorAll('div'));
  return candidates.some((div) => /^replying to\b/i.test((div.textContent ?? '').trim()));
}

/** Nearest earlier post in the same conversation, used as parent context. */
function previousPostText(root: Element): string {
  let node: Element | null = root;
  while (node) {
    let sibling: Element | null = node.previousElementSibling;
    while (sibling) {
      if (sibling.matches(SELECTORS.tweet)) return textOf(sibling);
      const nested = sibling.querySelector(SELECTORS.tweet);
      if (nested) return textOf(nested);
      sibling = sibling.previousElementSibling;
    }
    node = node.parentElement;
    if (node && node.matches('main')) break;
  }
  return '';
}

/**
 * Read one post out of the DOM. Returns null when there is no text to judge,
 * which covers media-only posts and promoted cards.
 */
export function extractPost(root: Element): ExtractedPost | null {
  const text = textOf(root);
  if (text.length < 3) return null;
  const reply = isReply(root);
  const parentText = reply ? previousPostText(root) : '';
  const id = statusIdOf(root) || `t-${Math.abs(hashString(text))}`;
  return {
    id,
    handle: handleOf(root),
    text,
    parentText,
    kind: reply ? 'reply' : 'post',
    hasMedia: root.querySelector(SELECTORS.media) !== null,
  };
}

/** Cheap string hash, only used to give an id to a post without a status link. */
export function hashString(input: string): number {
  let hash = 0;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash << 5) - hash + input.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

export { SELECTORS };
