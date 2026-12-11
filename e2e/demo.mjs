/**
 * End-to-end demo, no real credit spent.
 *
 * It serves a fake X timeline and a fake OpenRouter over TLS on 127.0.0.1, then
 * loads the built extension into Chromium and waits for a badge to appear. The
 * host resolver maps x.com and openrouter.ai to that local server, so the
 * extension under test is the one in dist/ and nothing is stubbed inside it.
 *
 * Run with a display:
 *   xvfb-run -a node e2e/demo.mjs
 *
 * On success it prints one JSON line and writes docs/evidence/badge.png.
 */
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:https';
import { mkdtempSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 8443;
const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');

const AI_TEXT =
  "In today's fast-paced world, growth isn't just about tactics — it's about clarity. " +
  'Leaders must delve into the data, unlock leverage and foster a seamless culture.';
const HUMAN_TEXT =
  'missed the bus twice today, then found a bakery that sells the good cheese. net positive.';

const TIMELINE = `<!doctype html>
<html><head><meta charset="utf-8"><title>x.com</title>
<style>body{font-family:system-ui;margin:0;background:#fff}article{border-bottom:1px solid #ddd;padding:12px 16px;display:block}article div{display:block;margin:2px 0}[role=group]{display:flex;gap:24px;margin-top:8px;color:#536471;font-size:13px}</style>
</head><body><main>
  <article data-testid="tweet">
    <div data-testid="User-Name"><a href="/humanwriter">Human Writer</a></div>
    <div data-testid="tweetText">${HUMAN_TEXT}</div>
    <a href="/humanwriter/status/1001">12:01</a>
    <div role="group"><button>Reply</button><button>Like</button></div>
  </article>
  <article data-testid="tweet">
    <div data-testid="User-Name"><a href="/growthguru">Growth Guru</a></div>
    <div data-testid="tweetText" style="white-space:pre-line">${AI_TEXT}</div>
    <a href="/growthguru/status/1002">12:02</a>
    <div role="group"><button>Reply</button><button>Like</button></div>
  </article>
</main></body></html>`;

function modelsPayload() {
  return {
    data: [
      {
        id: 'typesafe/jev-1.14',
        canonical_slug: 'typesafe/jev-1.14-20261014',
        name: 'Jev 1.14',
        context_length: 32768,
        created: 1790000000,
        architecture: { input_modalities: ['text', 'image'] },
        pricing: { prompt: '0.000000042', completion: '0' },
      },
      {
        id: 'mock/free-decider',
        canonical_slug: 'mock/free-decider',
        name: 'Free Decider',
        context_length: 8192,
        created: 1780000000,
        architecture: { input_modalities: ['text'] },
        pricing: { prompt: '0', completion: '0' },
      },
    ],
  };
}

/** Deterministic answers: the model-shaped post scores high, the human one low. */
function decisionPayload(body) {
  const state = body?.state ?? {};
  const text = typeof state.post_text === 'string' ? state.post_text : '';
  const isAi = text.includes('fast-paced') ? 0.93 : 0.04;
  return {
    id: 'gen-dec-local-1',
    model: 'typesafe/jev-1.14-20261014',
    provider: 'MockProvider',
    answers: {
      is_ai_generated: { type: 'noul', noul: isAi },
      authorship: {
        type: 'choice',
        choice: isAi > 0.5 ? 'ai_generated' : 'human',
        probabilities: { human: isAi > 0.5 ? 0.05 : 0.9, ai_generated: isAi, ai_engagement_bait: 0.01, unknown: 0.04 },
        confidence: 0.81,
      },
      ai_signal_strength: {
        type: 'score',
        score: isAi > 0.5 ? 1.9 : 0.1,
        legend: { '0': 'human', '1': 'mixed', '2': 'clear model output' },
        probabilities: { '0': 1 - isAi, '1': 0.05, '2': isAi },
        confidence: 0.7,
      },
    },
    usage: { input_tokens: 640, output_tokens: 88, cost: 0.0000266 },
  };
}

function startServer(certDir) {
  const key = readFileSync(join(certDir, 'key.pem'));
  const cert = readFileSync(join(certDir, 'cert.pem'));
  const server = createServer({ key, cert }, (req, res) => {
    const host = (req.headers.host ?? '').split(':')[0];
    const send = (status, payload, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof payload === 'string' ? payload : JSON.stringify(payload));
    };
    if (host === 'x.com' || host === 'www.x.com') return send(200, TIMELINE, 'text/html');
    if (req.url?.startsWith('/api/v1/models')) return send(200, modelsPayload());
    if (req.url?.startsWith('/api/v1/key')) {
      return send(200, { data: { label: 'sk-or-v1-test...', limit: 10, limit_remaining: 9.99, limit_reset: 'monthly' } });
    }
    if (req.url?.startsWith('/api/alpha/decisions')) {
      let raw = '';
      req.on('data', (chunk) => {
        raw += chunk;
      });
      req.on('end', () => {
        let body = {};
        try {
          body = JSON.parse(raw);
        } catch {
          /* the mock is forgiving on purpose */
        }
        send(200, decisionPayload(body));
      });
      return undefined;
    }
    return send(404, { error: 'not found' });
  });
  return new Promise((resolvePromise) => server.listen(PORT, '127.0.0.1', () => resolvePromise(server)));
}

function generateCert(dir) {
  execFileSync('openssl', [
    'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2',
    '-keyout', join(dir, 'key.pem'), '-out', join(dir, 'cert.pem'),
    '-subj', '/CN=x.com',
    '-addext', 'subjectAltName=DNS:x.com,DNS:www.x.com,DNS:openrouter.ai',
  ], { stdio: 'ignore' });
}

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const base = join(process.env.HOME ?? '', '.cache/ms-playwright');
  for (const dir of ['chromium-1255/chrome-linux-arm64/chrome', 'chromium-1255/chrome-linux/chrome']) {
    const candidate = join(base, dir);
    if (existsSync(candidate)) return candidate;
  }
  return undefined;
}

async function main() {
  if (!existsSync(join(DIST, 'manifest.json'))) {
    throw new Error('run `npm run build` before the demo');
  }
  const workDir = mkdtempSync(join(tmpdir(), 'ard-e2e-'));
  const certDir = mkdtempSync(join(tmpdir(), 'ard-cert-'));
  generateCert(certDir);
  const server = await startServer(certDir);

  const executablePath = findChrome();
  const context = await chromium.launchPersistentContext(join(workDir, 'profile'), {
    executablePath,
    headless: false,
    args: [
      `--disable-extensions-except=${DIST}`,
      `--load-extension=${DIST}`,
      '--host-resolver-rules=MAP x.com 127.0.0.1:8443, MAP www.x.com 127.0.0.1:8443, MAP openrouter.ai 127.0.0.1:8443',
      '--ignore-certificate-errors',
      '--no-first-run',
      '--no-default-browser-check',
    ],
  });

  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker', { timeout: 20_000 }));
    await worker.evaluate(async () => {
      await chrome.storage.local.set({
        openrouterApiKey: 'sk-or-v1-test-key-not-real',
        settings: {
          model: 'typesafe/jev-1.14',
          enabled: true,
          detectPosts: true,
          detectReplies: true,
          consentToSendText: true,
          localThreshold: 0,
          aiThreshold: 0.7,
          showUnsure: false,
          mutedAccounts: [],
          maxCallsPerMinute: 30,
        },
      });
    });

    const page = await context.newPage();
    page.on('console', (message) => console.error(`[page:${message.type()}] ${message.text()}`));
    page.on('pageerror', (error) => console.error(`[page:error] ${error.message}`));
    await page.goto('https://x.com/home', { waitUntil: 'domcontentloaded' });
    const badge = page.locator('.ard-badge');
    await badge.first().waitFor({ timeout: 20_000 });
    await page.waitForTimeout(1500);

    const badges = await page.locator('article[data-testid="tweet"]').evaluateAll((articles) =>
      articles.map((article) => ({
        text: article.querySelector('[data-testid="tweetText"]')?.textContent?.slice(0, 40) ?? '',
        badge: article.querySelector('.ard-badge')?.textContent ?? null,
        verdict: article.querySelector('.ard-badge')?.getAttribute('data-verdict') ?? null,
        title: article.querySelector('.ard-badge')?.getAttribute('title') ?? null,
      })),
    );

    mkdirSync(join(ROOT, 'docs/evidence'), { recursive: true });
    await page.screenshot({ path: join(ROOT, 'docs/evidence/badge.png'), fullPage: true });

    const flagged = badges.filter((b) => b.verdict === 'ai');
    const result = {
      ok: flagged.length === 1 && badges.some((b) => b.verdict === null),
      posts: badges.length,
      flagged: flagged.length,
      badges,
    };
    // Second phase: the bench page must load, run a couple of examples and
    // render a metrics table, all through the same service worker.
    const extensionId = new URL(worker.url()).host;
    const bench = await context.newPage();
    await bench.goto(`chrome-extension://${extensionId}/bench/bench.html`);
    await bench.locator('#models input').first().waitFor({ timeout: 15_000 });
    await bench.fill('#limit', '3');
    await bench.fill('#cap', '0.02');
    await bench.click('#start');
    await bench.locator('#table table tbody tr').first().waitFor({ timeout: 20_000 });
    const benchRows = await bench.locator('#table table tbody tr').count();
    const benchStatus = await bench.locator('#status').textContent();
    result.bench = { models: benchRows, status: (benchStatus ?? '').trim() };
    if (benchRows < 1) {
      result.ok = false;
      console.error('[bench] no metrics row rendered');
    }

    console.log(JSON.stringify(result));
    if (!result.ok) process.exitCode = 1;
  } finally {
    await context.close();
    server.close();
  }
}

await main();
