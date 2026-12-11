import { extractPost, isTweetArticle, SELECTORS } from './extract';
import { scoreLocally } from '../shared/heuristics';
import { API_KEY_STORAGE_KEY, loadApiKey, loadSettings } from '../shared/settings';
import type { Classification, Settings } from '../shared/types';
import type { Request, ResponseFor } from '../shared/messages';

/**
 * Content script: finds posts, runs the free local pre-filter, asks the service
 * worker for a verdict and draws one small badge per post.
 */

const PROCESSED_ATTR = 'data-ard-state';
const BADGE_CLASS = 'ard-badge';
const MAX_CONCURRENT = 2;

let settings: Settings;
let queue: Element[] = [];
let inFlight = 0;
let started = false;

function send<T extends Request>(request: T): Promise<ResponseFor<T>> {
  return chrome.runtime.sendMessage(request) as Promise<ResponseFor<T>>;
}

function badgeElement(): HTMLElement {
  const badge = document.createElement('span');
  badge.className = BADGE_CLASS;
  badge.setAttribute('role', 'note');
  return badge;
}

function renderBadge(article: Element, classification: Classification): void {
  let badge = article.querySelector<HTMLElement>(`.${BADGE_CLASS}`);
  if (!badge) {
    badge = badgeElement();
    const bar = article.querySelector(SELECTORS.actionBar);
    if (bar?.parentElement) bar.parentElement.insertBefore(badge, bar);
    else article.appendChild(badge);
  }
  const percent = Math.round(classification.aiProbability * 100);
  const labels: Record<Classification['verdict'], string> = {
    ai: `AI ${percent}%`,
    ai_bait: `AI bait ${percent}%`,
    unsure: `unsure ${percent}%`,
    human: 'human',
  };
  badge.dataset.verdict = classification.verdict;
  badge.textContent = labels[classification.verdict];
  badge.title = [
    `AI probability: ${percent}%`,
    `model: ${classification.model}`,
    classification.authorship ? `authorship: ${classification.authorship}` : '',
    classification.costUsd > 0 ? `cost: $${classification.costUsd.toFixed(6)}` : '',
    classification.cached ? 'from cache' : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function removeBadge(article: Element): void {
  article.querySelector(`.${BADGE_CLASS}`)?.remove();
}

function shouldSkip(post: { kind: 'post' | 'reply'; handle: string }): boolean {
  if (!settings.enabled) return true;
  if (post.kind === 'post' && !settings.detectPosts) return true;
  if (post.kind === 'reply' && !settings.detectReplies) return true;
  return settings.mutedAccounts.includes(post.handle.toLowerCase());
}

async function processArticle(article: Element): Promise<void> {
  const post = extractPost(article);
  if (!post) {
    article.setAttribute(PROCESSED_ATTR, 'empty');
    return;
  }
  if (shouldSkip(post)) {
    article.setAttribute(PROCESSED_ATTR, 'skipped');
    removeBadge(article);
    return;
  }
  if (!settings.consentToSendText) {
    // Nothing leaves the browser without the explicit opt-in.
    article.setAttribute(PROCESSED_ATTR, 'no-consent');
    return;
  }
  const local = scoreLocally(post.text);
  if (local.score < settings.localThreshold) {
    article.setAttribute(PROCESSED_ATTR, 'below-threshold');
    (article as HTMLElement).dataset.ardLocalScore = String(local.score);
    return;
  }
  (article as HTMLElement).dataset.ardLocalScore = String(local.score);

  const response = await send({ type: 'classify', post });
  if (!response.ok) {
    renderError(article, response.message);
    article.setAttribute(PROCESSED_ATTR, 'error');
    return;
  }
  const { classification } = response;
  if (classification.verdict === 'human' || (classification.verdict === 'unsure' && !settings.showUnsure)) {
    article.setAttribute(PROCESSED_ATTR, 'clean');
    removeBadge(article);
    return;
  }
  renderBadge(article, classification);
  article.setAttribute(PROCESSED_ATTR, 'flagged');
  // A cached verdict must not be re-requested when the node is recycled.
  if (classification.cached) article.setAttribute(PROCESSED_ATTR, 'flagged-cached');
}

function renderError(article: Element, message: string): void {
  const badge = article.querySelector<HTMLElement>(`.${BADGE_CLASS}`) ?? badgeElement();
  badge.dataset.verdict = 'error';
  badge.textContent = 'AI? error';
  badge.title = message;
  if (!badge.isConnected) {
    const bar = article.querySelector(SELECTORS.actionBar);
    if (bar?.parentElement) bar.parentElement.insertBefore(badge, bar);
    else article.appendChild(badge);
  }
}

function pump(): void {
  while (inFlight < MAX_CONCURRENT) {
    const article = queue.shift();
    if (!article) return;
    if (!article.isConnected || article.getAttribute(PROCESSED_ATTR)) continue;
    article.setAttribute(PROCESSED_ATTR, 'pending');
    inFlight += 1;
    void processArticle(article).finally(() => {
      inFlight -= 1;
      pump();
    });
  }
}

function enqueue(node: Element): void {
  if (queue.includes(node)) return;
  queue.push(node);
  pump();
}

function scan(root: ParentNode = document): void {
  if (root instanceof Element && isTweetArticle(root)) enqueue(root);
  for (const article of Array.from(root.querySelectorAll(SELECTORS.tweet))) {
    enqueue(article);
  }
}

const observer = new MutationObserver((mutations) => {
  for (const mutation of mutations) {
    for (const node of Array.from(mutation.addedNodes)) {
      if (node instanceof Element) scan(node);
    }
  }
});

async function start(): Promise<void> {
  if (started) return;
  started = true;
  settings = await loadSettings();
  if (!settings.enabled) return;
  const apiKey = await loadApiKey();
  if (!apiKey) {
    // Without a key nothing is measured. Stay retryable: saving the key in the
    // popup must start this tab without a reload.
    started = false;
    return;
  }
  scan();
  observer.observe(document.body, { childList: true, subtree: true });
}

chrome.storage.onChanged.addListener(async (changes, area) => {
  if (area !== 'local') return;
  // A key saved in the popup must start this tab without a reload. When the key
  // and the settings arrive together, start() reads the settings itself.
  if (!started && API_KEY_STORAGE_KEY in changes) {
    await start();
    return;
  }
  if (started && ('settings' in changes || API_KEY_STORAGE_KEY in changes)) {
    settings = await loadSettings();
    // Settings changed: forget what was drawn so the new gate applies.
    for (const article of Array.from(document.querySelectorAll(SELECTORS.tweet))) {
      article.removeAttribute(PROCESSED_ATTR);
      removeBadge(article);
    }
    queue = [];
    scan();
  }
});

void start();
