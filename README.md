# Offramp

Offramp finds the closed-model calls in a codebase, replays each one on open models hosted on [Nebius Token Factory](https://tokenfactory.nebius.com), and tells you which calls to migrate, which to keep, and what the patch looks like. Every verdict comes with the measured pass rate, cost and latency behind it.

- Live product: https://offramp-nu.vercel.app (no login)
- Pitch video (89 seconds): https://offramp-nu.vercel.app/pitch.mp4
- Pitch slides: https://offramp-nu.vercel.app/pitch.html
- Submission answers and full results: [SUBMISSION.md](SUBMISSION.md)

## What it does

| Page | What you get |
|---|---|
| Connect (`/`) | Scan a GitHub repository, or open the bundled sample audit of a helpdesk app. |
| Audit overview (`/audit`) | Every OpenAI, Anthropic and Google call found, each with a verdict: migrate, migrate with review, or keep closed. Click a call to see every test case and each model's answer. |
| Migration plan (`/migrate`) | A code patch that points the call at Token Factory, and a fallback config that keeps the closed model as backup. |
| Compare a task (`/compare`) | Paste one prompt and compare open models against your own closed model, using your key. |
| Code review (`/review`) | Three open models review a pull request in a loop and two others verify each finding. |
| Model catalogue (`/models`) | The open models and prices the tool chooses from. |

## Measured results

Measured on 2 December 2026. The details, limits and proof links are in [SUBMISSION.md](SUBMISSION.md).

- **Audit** (sample helpdesk app, 12 test cases per call): an open model matched the closed original's accuracy on three of five measured calls at 43% to 97% lower cost. One call is "migrate with review" and one is "keep closed", because the open model that matches it costs more.
- **Code review** (two sample pull requests, three runs each): 5/5, 5/5 and 4/5 planted defects confirmed, at $0.031 to $0.039 and 36 to 63 seconds per review. On a pull request with no known defect, one low-severity finding was confirmed per run. This has not been compared with a closed-model reviewer.

## How it works

1. **Scan.** Static analysis finds each closed-model call. NVIDIA Nemotron 3 Ultra reads the surrounding code and writes down the task, prompt, output format and whether personal data is sent.
2. **Replay.** The same inputs go to the call's current model (with your key) and to five open models. Answers are scored against known answers, or by two judge models from different families for free text.
3. **Decide.** Each call gets a verdict with pass rate, cost per request and latency, then a patch and a fallback config.

The browser runs an audit as many short requests, so nothing outlives a serverless time limit. Nothing is stored on the server: no repository code, no keys, no results.

## Run it locally

Requires Node.js and pnpm.

```bash
pnpm install
echo "NEBIUS_API_KEY=your-token-factory-key" > .env.local
pnpm dev
```

Open http://localhost:3000. Only `NEBIUS_API_KEY` is needed to run the app. Keys for closed providers are entered in the browser per request and are never stored.

### Scripts

```bash
# Re-run the sample audit offline and write public/demo/audit.json.
# Set OPENAI_API_KEY, ANTHROPIC_API_KEY or GEMINI_API_KEY in .env.local to measure the closed originals too.
pnpm tsx --env-file=.env.local scripts/run-audit.ts --cases 12 --out public/demo/audit.json

# Run the code review loop on the sample pull request with planted defects, or on the clean one.
pnpm tsx --env-file=.env.local scripts/review-check.mts
pnpm tsx --env-file=.env.local scripts/review-check.mts clean
```

## Where things are

- `src/lib/scanner`: finds and describes call sites.
- `src/lib/evals`: test cases, replay, scoring and verdicts.
- `src/lib/migrate`: patch and fallback config.
- `src/lib/review`: the code review loop, prompts and answer parsing.
- `src/lib/llm`: the Token Factory client and the closed-provider clients.
- `src/app`: pages and API routes (Next.js 16 App Router).
- `public/demo`: the measured results the product and the submission link to.

## Limits

- Test sets are small (12 cases per call) and were written for the sample app, not taken from production traffic.
- Calls that use tool calling or images are detected but cannot be replayed yet.
- The app has no login and no rate limit. If you deploy it publicly, set a spend cap on the Token Factory key it uses.
