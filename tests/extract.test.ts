// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { extractPost, isTweetArticle } from '../src/content/extract';

function post(html: string): HTMLElement {
  document.body.innerHTML = html;
  const article = document.querySelector('article[data-testid="tweet"]');
  if (!article) throw new Error('fixture did not parse');
  return article as HTMLElement;
}

const ACTIONS = '<div role="group"><button>reply</button></div>';

describe('extractPost', () => {
  it('reads text, handle and status id of a top-level post', () => {
    const article = post(`
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/someone">Someone</a></div>
        <div data-testid="tweetText">  a   normal post </div>
        <a href="/someone/status/1234567890">time</a>
        ${ACTIONS}
      </article>`);
    expect(isTweetArticle(article)).toBe(true);
    const result = extractPost(article);
    expect(result).toMatchObject({
      id: '1234567890',
      handle: 'someone',
      text: 'a normal post',
      kind: 'post',
      hasMedia: false,
    });
  });

  it('marks a reply and takes the parent text from the post above it', () => {
    document.body.innerHTML = `
      <div>
        <article data-testid="tweet">
          <div data-testid="User-Name"><a href="/parent">Parent</a></div>
          <div data-testid="tweetText">the original point</div>
          <a href="/parent/status/111">time</a>
        </article>
        <article data-testid="tweet">
          <div>Replying to @parent</div>
          <div data-testid="User-Name"><a href="/replier">Replier</a></div>
          <div data-testid="tweetText">great take, so true</div>
          <a href="/replier/status/222">time</a>
          ${ACTIONS}
        </article>
      </div>`;
    const replies = document.querySelectorAll('article[data-testid="tweet"]');
    const result = extractPost(replies[1] as Element);
    expect(result).toMatchObject({ kind: 'reply', parentText: 'the original point', id: '222' });
  });

  it('returns null for a media-only post', () => {
    const article = post(`
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/someone">Someone</a></div>
        <div data-testid="tweetPhoto"></div>
        ${ACTIONS}
      </article>`);
    expect(extractPost(article)).toBeNull();
  });

  it('flags media when a photo is present next to text', () => {
    const article = post(`
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/someone">Someone</a></div>
        <div data-testid="tweetText">look at this</div>
        <div data-testid="tweetPhoto"></div>
        ${ACTIONS}
      </article>`);
    expect(extractPost(article)?.hasMedia).toBe(true);
  });

  it('falls back to a content id when the post has no status link', () => {
    const article = post(`
      <article data-testid="tweet">
        <div data-testid="User-Name"><a href="/someone">Someone</a></div>
        <div data-testid="tweetText">no link here</div>
        ${ACTIONS}
      </article>`);
    expect(extractPost(article)?.id).toMatch(/^t-/);
  });
});
