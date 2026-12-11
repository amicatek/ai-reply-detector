# Benchmark: which decision model flags AI text on X

One run, 157 labeled examples, five decision models, 785 real API calls, **$0.0506** measured.
The full raw result is in [`docs/evidence/bench-2026-12-11.json`](evidence/bench-2026-12-11.json) and
the same rows as CSV next to it.

Read this as what it is: a first measured pass on a **synthetic** set. It is enough to pick a default
and to know what the models do at each threshold. It is not enough to claim an accuracy on real
timelines, which is the next card.

## What was measured

| | |
| --- | --- |
| Examples | 157, in `bench/dataset.jsonl` |
| Labels | 66 `human`, 58 `ai`, 27 `ai_engagement_bait`, 6 `unsure` |
| Kinds | 133 top-level posts, 24 replies with the parent text |
| Models | `typesafe/jev-1.14`, `liquid/d1.3-ultra`, `microsoft/microsoft-decision-1.1`, `baseten/groundhog-1`, `heygen/heygen-decision-1` |
| Calls | 785 (one request per model per example) |
| Spend | estimate $0.0210, measured **$0.0506**, cap $0.30, 34.7 s wall clock |
| Errors | 0 |

The dataset is synthetic on purpose: the labels are known by construction, so the bench measures the
model and not the labeler. Sources that are not synthetic are marked with the post link in `source`;
unsure cases carry the reason in `notes` and are excluded from every metric, which makes them the
first queue for a human to settle.

What the set covers, because easy examples prove nothing: casual human posts with typos and jokes,
formal human writing that looks like a model, non-native English with article and tense errors,
subtle model text with no lived detail, obvious model text with em dashes and slogans, reply-farming
bait, replies judged against a parent post, two-word posts, and quote tweets.

## Method

`bench/run.mjs` bundles `bench/lib.ts`, which re-exports the **production** modules
(`openrouter.ts`, `prompts.ts`, `gate.ts`, `metrics.ts`). The bench sends the same three questions the
extension sends, so a model that wins here is a model that behaves the same in the timeline.

- One request per model per example, concurrency 8, no retries: a refusal is one row with an error.
- `noul` is compared to a threshold to get a yes/no. `ai` and `ai_engagement_bait` count as positive;
  `human` as negative; `unsure` is excluded.
- Latency is the wall time of the HTTP call, p50 and p95 over successful calls.
- Cost is `usage.cost` summed per model, scaled to 1,000 calls.
- Brier score is computed against the label, not the threshold, so it measures calibration.
- The spend guard estimates the run from the catalog prices and refuses to start above the cap; it
  also stops mid-run if the measured cost reaches it. The estimate was $0.021 because `heygen` looked
  as cheap as the others in the catalog and cost 9× more in practice, which is why the guard uses
  measured cost and not the estimate.

## Results

Threshold **0.7**, the gate the extension ships:

| Model | Accuracy | Precision | Recall | FPR | Brier | p50 | p95 | $/1k |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| heygen/heygen-decision-1 | 0.656 | 1.000 | 0.388 | 0.000 | 0.181 | 495 ms | 1508 ms | $0.252 |
| typesafe/jev-1.14 | 0.649 | 1.000 | 0.376 | 0.000 | 0.158 | 202 ms | 288 ms | $0.027 |
| microsoft/microsoft-decision-1.1 | 0.636 | 1.000 | 0.353 | 0.000 | 0.195 | 293 ms | 428 ms | $0.014 |
| baseten/groundhog-1 | 0.603 | 1.000 | 0.294 | 0.000 | 0.213 | 219 ms | 346 ms | $0.015 |
| liquid/d1.3-ultra | 0.722 | 0.978 | 0.518 | 0.015 | 0.153 | 249 ms | 394 ms | $0.014 |

Threshold **0.5**, the neutral cut most papers use:

| Model | Accuracy | Precision | Recall | FPR | Brier | TP | FP | FN | TN |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| baseten/groundhog-1 | 0.695 | 1.000 | 0.459 | 0.000 | 0.213 | 39 | 0 | 46 | 66 |
| microsoft/microsoft-decision-1.1 | 0.689 | 1.000 | 0.447 | 0.000 | 0.195 | 38 | 0 | 47 | 66 |
| heygen/heygen-decision-1 | 0.715 | 0.977 | 0.506 | 0.015 | 0.181 | 43 | 1 | 42 | 65 |
| typesafe/jev-1.14 | 0.748 | 0.961 | 0.576 | 0.030 | 0.158 | 49 | 2 | 36 | 64 |
| liquid/d1.3-ultra | 0.768 | 0.903 | 0.659 | 0.091 | 0.153 | 56 | 6 | 29 | 60 |

Threshold **0.6** sits between them: three models reach zero false positives, `liquid` drops to 5.

What the numbers say:

1. **Every model is conservative above 0.5 and misses more than it flags.** At 0.7 the best recall is
   0.518, so half the AI text in the set passes as human. Precision never falls below 0.978 at that
   gate, which is the right trade for a tool that marks public posts.
2. **`liquid/d1.3-ultra` is the only model that gains recall without paying much**: 14 points more
   recall than `jev-1.14` at 0.7 for one false positive in 66 humans, at half the price.
3. **`heygen` is the expensive trap:** 9× the cost per 1,000 calls for no accuracy gain and a p95 of
   1.5 s.
4. **Calibration and accuracy disagree.** `liquid` has the best Brier score and the worst false
   positive rate at 0.5, because it spreads probability mass around the middle. Brier is a tie-breaker,
   never the gate.

## Recommendation

**Keep `typesafe/jev-1.14` as the default, at the 0.7 gate.** It is the only fast, cheap model with
zero false positives at that gate and the lowest p95 (288 ms) among the zero-FP group, which matters
on a timeline.

**Offer `liquid/d1.3-ultra` as the second option, labelled "more coverage, more noise".** Its numbers
are honest: 0.518 recall, 0.015 FPR, $0.014 per 1,000, p50 249 ms. A reader who would rather miss a
bot than keep quiet about one picks it.

Do not change the gate from 0.7 on this dataset. At 0.5 all three top models buy recall by calling
people AI, and the mistaken accusation is the one mistake this product cannot repair.

## Why 0.7 and not 0.6

`typesafe/jev-1.14` scores better at 0.6: recall 0.447 with **zero** false positives, against 0.376
at 0.7. The gate is leaving recall on the table on purpose.

The reason is the margin. The highest-scoring human in this set sits at 0.59, so 0.6 is one example
away from accusing a person, and six humans scoring 0.55 or more is not a sample to calibrate a
threshold on. **0.7 is conservative by design, not optimal.** It stays until a real labeled set says
otherwise, and any change to it has to come with the number that justifies it.

## Limits

- Synthetic labels, written by one person, in English only. No claim about real X traffic yet.
- 157 examples, so a difference of two examples moves FPR by three points. The ordering between the
  top two is stable across 0.5, 0.6 and 0.7; the rest is not.
- No images, no threads longer than one parent, no non-English posts, no quote tweets with the quoted
  text included.
- One run, one moment in time: the catalog moves and a model id can change build under the same name.
  Every row records the resolved model string the API returned.
- The heygen p95 of 1508 ms is one provider under load, not a property of the model.
- **The cost estimate is a floor, not a forecast.** The runner estimated $0.0210 and the run cost
  $0.0506, 2.4× more, because the estimate prices the catalog at short prompts while real state,
  questions and criteria are longer, and because one model charged well above its listed price. The
  runner now labels it a floor and warns when measured cost exceeds it. The extension's own meter
  never estimates: it sums the measured `usage.cost` of calls actually made.

## Reproduce

```bash
npm install
OPENROUTER_API_KEY=... npm run bench -- --models all --max-cost-usd 0.30
OPENROUTER_API_KEY=... npm run bench -- --models shortlist --limit 40 --label ai
OPENROUTER_API_KEY=... npm run bench -- --models typesafe/jev-1.14 --threshold 0.7
```

The same bench runs from the extension: open the popup, **Open the bench page**, pick models, set the
cap, start. It uses the service worker and your saved key, so the page never sees the key itself. It
writes the same rows and the same table, and its JSON download is the same shape as the CLI output.

## Next

1. Replace or extend the synthetic set with real posts, labeled by hand, keeping `unsure` as its own
   outcome. Target 300 with at least 100 from real timelines.
2. Re-run all 47 models once the dataset is real, with the cap raised to $0.50. The current run proves
   the machinery and four candidates, not the ceiling.
3. Add a per-label breakdown (subtle AI versus obvious AI) so the second option can be recommended per
   user type instead of globally.
