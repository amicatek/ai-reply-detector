# Security policy

## What this extension holds

- **Your OpenRouter API key**, in `chrome.storage.local` for your Chrome profile. It is sent only to
  `openrouter.ai`, as a bearer token. It is never sent anywhere else, never logged, and never synced
  to another device through `chrome.storage.sync`.
- **Verdicts**, in a local cache keyed by a hash of the post text.

There is no backend, no account and no telemetry, so there is no server of ours to breach. If your
key leaks, the leak is either this browser profile or a key you pasted somewhere else.

## Reporting a vulnerability

Do not open a public issue for a security problem. Use GitHub's private reporting on this repository:
**Security** tab, then **Report a vulnerability**. That opens a private advisory only the maintainers
can read.

Please include:

- What an attacker gains, and what they need to start (a page they control, a Chrome profile, the
  network).
- Steps to reproduce, with the extension version and Chrome version.
- Whether the API key or the post text is exposed. That distinction decides how fast we move.

We aim to answer within three working days. This is a small project, not a product with a hotline.

## In scope

- Reading the API key without the user's action.
- Sending post text to any host other than `openrouter.ai`.
- Drawing a verdict from a page the user did not ask to classify (a hostile page framing X, an
  injected script, content spoofing that fakes a trusted badge).
- Injecting content into an X page through extension code.
- Breaking the consent gate: any network call while the consent checkbox is off.

## Out of scope

- A wrong probability. That is a model-quality question; open a normal issue.
- Anything that needs the user to paste their key into a page that asks for it.
- Chrome Web Store policy, which does not apply yet: this build is not published.
- Attacks that need malware already running on the user's machine.

## Practices in this repository

- No secret is committed. `.gitignore` covers `.env`, `*.zip` and build output from the first commit.
- The production bundle has zero runtime dependencies: no supply chain inside the extension itself.
- `npm audit` runs in CI on every push to `main`.
- A refused classification is never retried automatically, so a hostile page cannot loop the key.
