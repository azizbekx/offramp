# Offramp: submission answers

Live product: https://offramp-nu.vercel.app (no login, no install)
Pitch slides: https://offramp-nu.vercel.app/pitch.html (arrow keys or click to advance; slide 4 is an animated walkthrough of the product; a static copy is at /pitch-static.html)
Measurement data (proof link): https://offramp-nu.vercel.app/demo/audit.json (audit) and https://offramp-nu.vercel.app/demo/review-check.json (code review)

All numbers below were measured on 2 December 2026. The audit numbers are from the bundled sample helpdesk app, 12 test cases per task. The code review numbers are from two bundled sample pull requests, three runs each.

## What did you build, and what problem does it solve?

Product teams ship features on one closed model and never find out which of those calls an open model could handle. The engineering lead owns a bill that grows with every feature, and a single provider that can reprice, deprecate a model or cut access. Checking an alternative today means hand-building a test set for each call and comparing answers by eye. That is slow manual work per call, so it does not get done, and the team stays locked in by default.

Offramp does that work. Point it at a GitHub repository and it finds every OpenAI, Anthropic and Google call in the code, works out what each call does, and replays it on open models hosted on Nebius Token Factory alongside the original model. For each call it returns a verdict (migrate, migrate with review, or keep closed) with the pass rate, cost per request and latency behind it, then generates the code patch and a fallback config so the call keeps working if a provider cuts off. A team without a repository to connect can paste a single prompt on the "Compare a task" page and get the same side-by-side comparison.

The user is an engineering lead or CTO at a company with model calls in production. They hit this problem every time the bill arrives, a model is deprecated or a new open model is released. Would they pay: the audit shows the saving in dollars per call, so the price can be a share of that measured saving.

Why this can be a company: the audit is a one-off, but the need is not. Open models and prices keep changing, so the recurring product is re-running the customer's own test suite on every new release and keeping a tested fallback wired in for every call.

Try it in 60 seconds: open the link and click "Open sample audit" (seven calls, each with a verdict measured against the closed model it uses today). Click "Refund request extraction" and its Cases tab to see every answer side by side. Then open "Migration plan" and press "Generate patch". To watch a full audit run now, click "Scan sample repo live" (about a minute).

## Models and Token Factory use

Every model that produces output runs on Nebius Token Factory. The audit uses seven open models for three jobs:

- **NVIDIA Nemotron 3 Ultra** reads the code around each call and writes down the task, prompt, variables, output format and whether personal data is sent. It also writes test inputs when none exist and rewrites non-OpenAI SDK code for the migration patch.
- **Replay candidates**: NVIDIA Nemotron 3.5 Lightning, Qwen3 30B Instruct, gpt-oss-120b, NVIDIA Nemotron 3 Super 120B and DeepSeek V4.1 Flash. They form a price ladder from $0.06 to $0.30 per million input tokens, so the tool can pick the cheapest model that clears the quality bar for each call.
- **Two judges** for free-text answers: NVIDIA Nemotron 3 Ultra and MiniMax M3. They come from different model families, neither is a replay candidate (so no model grades its own answer), and a pass requires both to agree, because a single model judge is unreliable.

The code review page (see "Next step" below) reuses three of these as reviewers and MiniMax M3 as a verifier, and adds an eighth open model, Kimi K3.1 Pro, as the second verifier.

Closed models (OpenAI gpt-6.2-sol and gpt-6-luna, Anthropic claude-sonnet-5-5 and claude-haiku-5-5) are used for one thing only: as the baseline being measured, called with the customer's own key. They never produce output for the product.

Architecture and reliability: the browser runs the audit as many short requests (at most four at a time), so no request outlives a serverless time limit and a full audit of the sample app finishes in about a minute. Requests retry on rate limits and server errors. If the code-reading model fails, the scan falls back to static analysis alone and says so. Nothing is stored on the server: no repository code, no keys, no results.

## Measurable model advantage

Baseline: the closed model each call uses today, run through its own API on the same 12 inputs. Open models ran on Nebius Token Factory.

| Call | Closed original | Open model | Correct (open vs closed) | Cost per 1,000 requests (open vs closed) | Median latency (open vs closed) | Verdict |
|---|---|---|---|---|---|---|
| Refund request extraction (JSON) | gpt-6.2-sol | Nemotron 3.5 Lightning | 12/12 vs 12/12 | $0.032 vs $1.107 (97% lower) | 614 ms vs 2,287 ms | Migrate |
| Customer urgency rating (label) | claude-haiku-5-5 | Nemotron 3.5 Lightning | 11/12 vs 11/12 | $0.013 vs $0.031 (57% lower) | 349 ms vs 569 ms | Migrate |
| Invoice extraction (JSON) | gpt-6-luna | Nemotron 3.5 Lightning | 12/12 vs 12/12 | $0.045 vs $0.079 (43% lower) | 820 ms vs 1,333 ms | Migrate |
| Support handoff summary (free text) | claude-sonnet-5-5 | DeepSeek V4.1 Flash | 12/12 judged equivalent by both judges | $0.205 vs $4.190 (95% lower) | 1,659 ms vs 2,630 ms | Migrate with review |
| Ticket triage (label) | gpt-6-luna | gpt-oss-120b | 12/12 vs 12/12 | $0.077 vs $0.035 (open costs more) | 377 ms vs 967 ms | Keep closed |

Nemotron 3.5 Lightning matched the closed model's accuracy on three of the five calls at 43% to 97% lower cost and lower latency. On ticket triage it scored 11/12 against the original's 12/12, and the open model that does match costs more, so the tool says to stay.

All five replay candidates on the four known-answer calls (48 cases):

| Model | Correct | Mean cost per 1,000 requests | Mean median latency |
|---|---|---|---|
| Closed originals (gpt-6.2-sol, gpt-6-luna, claude-haiku-5-5) | 47 / 48 | $0.313 | 1,289 ms |
| NVIDIA Nemotron 3.5 Lightning | 46 / 48 | $0.027 | 502 ms |
| Qwen3 30B | 45 / 48 | $0.036 | 506 ms |
| DeepSeek V4.1 Flash | 48 / 48 | $0.110 | 535 ms |
| NVIDIA Nemotron 3 Super | 44 / 48 | $0.123 | 613 ms |
| gpt-oss-120b | 48 / 48 | $0.135 | 759 ms |

Read this second table with care: the closed mean of $0.313 is dominated by one call (gpt-6.2-sol at $1.107). On the other three calls the closed originals are cheap models, and DeepSeek, Nemotron 3 Super and gpt-oss-120b cost more than they do. Only Nemotron 3.5 Lightning and Qwen3 30B are cheaper than the original on all four.

The audit used 610 requests on Token Factory ($0.20) and 60 requests on the closed providers ($0.07).

Control over behaviour: switching reasoning off for replay took Nemotron 3.5 Lightning from 5.2 s to 0.4 s on one test classification call, with the same answer.

Limits of this measurement:
- 12 cases per call is a small sample.
- The test cases were written for the sample app, not taken from production traffic.
- Open models ran with reasoning switched off; the closed models ran at their defaults.
- The support-reply call uses a Google model and no Google key was available, so it was compared with an open reference model only, and the report says so.

Proof: https://offramp-nu.vercel.app/demo/audit.json holds every input, output, score, latency and cost. The same data is browsable under "Open sample audit".

## Next step, already running: code review on open models

The audit covers single calls. The harder question is whether open models can take over multi-step work that teams hand to a closed model today, and code review is the first one we tested. The "Code review" page takes a pull request (a GitHub URL, a pasted diff or a bundled sample) and runs a loop on Token Factory:

- **Three reviewers** from different families (DeepSeek V4.1 Flash, gpt-oss-120b, NVIDIA Nemotron 3 Super) read the diff on their own, then read it again knowing what was already found and report only what is missing.
- **Two verifiers** from two other families (Kimi K3.1 Pro, MiniMax M3) see the diff and the candidate findings. They can reject a finding but cannot add one, and a finding is shown as confirmed only when both confirm it. Split votes are shown as split, not hidden.

Measured on 2 December 2026 on the two bundled sample pull requests, three runs each:

| Sample pull request | Result (3 runs) | Cost per review | Time per review |
|---|---|---|---|
| Refund endpoint with 5 planted defects | 5/5, 5/5 and 4/5 planted defects confirmed by both verifiers (14 of 15) | $0.031 to $0.039 | 36 to 63 s |
| Page-size change with no known defect | 1 low-severity finding confirmed in each run; no high or medium finding confirmed | $0.011 to $0.018 | 24 s |

In the 4/5 run the missed defect (card number written to the logs) was found by all three reviewers and confirmed by one verifier, so it was shown as a split vote. On the clean sample the confirmed finding was the same each time (the page-size parser accepts "12abc" as 12, which contradicts its own comment), and the false "SQL injection" candidates that reviewers raised in two of the three runs were rejected by both verifiers.

Limits of this measurement:
- One small sample diff for each case, with defects we planted ourselves. It shows the loop works; it does not show how it does on real pull requests.
- No closed model was run on these diffs, so there is no claim here that this matches or beats a closed-model reviewer.
- DeepSeek V4.1 Flash alone found all five planted defects in every run, so this sample cannot show what the other two reviewers add.
- On the planted sample the loop also confirmed two to three findings per run that we did not plant (for example a missing transaction). They are not scored.

Proof: https://offramp-nu.vercel.app/demo/review-check.json holds the raw output of all six runs. To reproduce: open "Code review", choose "Sample PR: 5 planted bugs" and press "Run review".

## Responsible design

- "Keep closed" is a real verdict. In the sample audit 2 of 7 calls stay on the closed model: one because the matching open model costs more than the original, one because it uses tool calling that this version cannot replay.
- Free-text answers never get an automatic "migrate". Two judges from different families must both agree, and the verdict is still "review a sample before switching".
- No number is shown without a measurement. A saving appears only when the original model was run through its own API; without a key the report says the comparison is against known answers or another open model.
- Provider keys and repository tokens are sent once per request and never stored or logged. The repository is fetched, scanned in memory and discarded.
- Calls whose prompts carry personal data (names, emails, order numbers) are flagged, with the hosting region of the recommended model.
- Every migration patch says it was generated from the scanned snippet and must be reviewed before merging.

## NVIDIA Nemotron bounty

Nemotron models do three of the product's jobs: Nemotron 3 Ultra reads code and structures every call site and is one of the two judges, Nemotron 3 Super is a replay candidate, and Nemotron 3.5 Lightning is the recommended replacement for three of the five measured calls in the sample audit (97%, 57% and 43% lower cost than the closed original at equal accuracy).
