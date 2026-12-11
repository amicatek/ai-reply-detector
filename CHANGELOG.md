# Changelog

All notable changes to this project. Format based on Keep a Changelog; versions follow SemVer.

## [0.1.0] - 2026-12-11

First delivery. Not published on the Chrome Web Store.

### Added

- Benchmark: `bench/dataset.jsonl` (157 labeled examples), `npm run bench` with a spend guard and
  JSON/CSV output, a bench page inside the extension, metrics in `src/shared/metrics.ts`, and
  `docs/BENCHMARK.md` with five models measured on 785 real calls for $0.0506.
- Manifest V3 extension: popup, content script on `x.com` and `twitter.com`, service worker.
- OpenRouter key handling in `chrome.storage.local`, with a **Test key** button that reads the
  remaining limit from `GET /api/v1/key` and never spends credit.
- Live model picker fed by `GET /api/v1/models?output_modalities=decisions`, cheapest first, with
  context size and image support.
- One Decisions API request per post with three questions: `noul` (was this written by a model),
  `choice` (human, generated, engagement bait, unknown) and `score` (signal strength).
- Free local pre-filter with seven signals, so a normal timeline costs nothing.
- One badge per flagged post, in the action bar, with probability, model, authorship and cost in the
  tooltip.
- Cache of verdicts, 7 days, 400 entries, keyed by a hash of the text.
- Per-minute local cap, cost meter and a privacy opt-in that is off by default.
- Muted accounts, posts/replies toggles, sensitivity sliders.
- 37 unit tests, a Chromium end-to-end demo that spends no credit, and one recorded live API run in
  `docs/evidence/live-run.json`.
- Docs: README, SPEC, CONTRIBUTING, SECURITY, MIT license, issue templates, workflow that closes
  external pull requests.
