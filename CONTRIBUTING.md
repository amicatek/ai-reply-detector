# Contributing

Thanks for caring about this. Two things to know before you write code.

## Issues are open, pull requests are closed

The repository accepts **issues** and closes **pull requests whose branch comes from a fork**. GitHub
does not allow disabling PRs, so a workflow does it: `.github/workflows/close-external-prs.yml`
closes any PR from a fork and leaves a comment pointing here. A branch pushed to this repository is a
maintainer's work and stays open. Do not take it personally, and do not open a PR to argue about it.

That workflow reacts to the end of the pull request's CI run, not to the pull request itself, because
`pull_request_target` never starts on this repository. GitHub holds the CI of a first-time outside
contributor until a maintainer approves the run, and while it is held the close step does not run
either. So a first pull request from a new contributor can stay open until a maintainer closes it by
hand. The automation covers the repeat case; the first one may need a person.

## How to contribute

1. Open an [issue](https://github.com/amicatek/ai-reply-detector/issues/new/choose). Two templates:
   bug report and feature request. One issue per problem.
2. For a bug, include the model you were using (`id` from the popup), the verdict if any, and the
   error text from the badge tooltip. Do not paste your API key, and do not paste somebody's full
   post: a paraphrase is enough.
3. A maintainer decides whether it becomes code. If it does, a maintainer writes it and references
   your issue.
4. If you fork it and build your own version, the MIT license already gives you that right. You do
   not need permission and you do not need to send it back.

## What a good report contains

- What you expected, what happened, and the exact post shape (top-level post, reply, quote).
- Chrome version, extension version, and the model id.
- Whether the privacy checkbox was on. With it off, nothing is classified and that is not a bug.
- If a badge is wrong: the post text, the probability shown, and why you think the call is wrong.
  Text quoted in an issue is public, so only paste what you would post yourself.

## Code, if you are a maintainer

```bash
npm install
npm run typecheck
npm test
npm run build
xvfb-run -a node e2e/demo.mjs
```

Rules the maintainers hold themselves to:

- Everything in English: code, comments, commits, docs, UI strings, file names.
- One judgment per question. Code owns thresholds; the model owns probabilities. `src/shared/gate.ts`
  is the file people audit, so keep constants next to the mistake they prevent.
- Never log a key, a post text, or an answer. No `console.log` in a path that sees user text.
- A new selector or a new question needs a test. A threshold change needs the probe numbers in the
  commit message.
- No dependency without a reason. The production extension has zero runtime dependencies.

## Commit messages

Conventional commits, imperative, English: `feat(content): read parent text for replies`,
`fix(gate): keep the unsure band off by default`.
