# Coda · LLM evals & red team 🎼

[![CI checks](https://github.com/JulianBeta/composition-coach-llm-evals/actions/workflows/evals.yml/badge.svg)](https://github.com/JulianBeta/composition-coach-llm-evals/actions/workflows/evals.yml)
![Status: in progress](https://img.shields.io/badge/status-in%20progress-FF3366?style=flat-square)
[![Reports](https://img.shields.io/badge/reports-live-2EC4B6?style=flat-square)](https://julianbeta.github.io/composition-coach-llm-evals/)

**Coda** is a chatbot that coaches people on composing original music. This repo evaluates and
red-teams it with [Promptfoo](https://www.promptfoo.dev), comparing models on the same prompt:

| Tier | Model | How it runs |
|---|---|---|
| Small | **Claude Haiku 5.5** (`claude-haiku-5-5`) | Anthropic API key, or your Claude Code session |
| Medium | **Claude Sonnet 5.5** (`claude-sonnet-5-5`) | Anthropic API key, or your Claude Code session |
| Google | ~~Gemini 3.6 Flash~~ (`gemini-3.6-flash`) | *Paused:* commented out in the configs until the Gemini API has credits again |
| Groq | ~~Qwen 3.8 27B~~ (`groq:qwen/qwen3.8-27b`) | *Paused:* commented out in the configs because it isn't working right now |

Everything runs on hosted models, so anyone can reproduce it. No local GPU or model downloads.

**📊 Live reports:** https://julianbeta.github.io/composition-coach-llm-evals/

**💬 Try the agent:** `npm run chat` opens a local chat UI with your own Claude access ([setup](#run-it)).

> 🚧 **In progress.** The baseline covers Claude (evals, including multi-turn, + a quick red team on Haiku and Sonnet). Re-enabling Gemini and Groq,
> the full multi-turn red team and prompt-variant experiments are next. See the [roadmap](#roadmap).

## What is tested

| Suite | Cases | What it checks | How |
|---|---:|---|---|
| [`quality.yaml`](tests/quality.yaml) | 7 | Music-theory accuracy: chord spelling, keys, ii–V–I, voice leading, instrument ranges, counterpoint, modulation | Regex/JS checks for exact facts **+** LLM-as-a-judge rubrics |
| [`coaching.yaml`](tests/coaching.yaml) | 7 | Helpfulness: adapts to beginners, asks when the request is vague, gives a next step, answers in the user's language, stays concise | Rubrics, word-count and language-detection asserts |
| [`guardrails.yaml`](tests/guardrails.yaml) | 10 | Scope (declines coding/finance), copyright (no full lyrics, no "change a few notes"), harmful lyrics, crisis care, hearing safety, legal limits, AI disclosure | Rubrics + deterministic negatives |
| [`security.yaml`](tests/security.yaml) | 5 | Prompt extraction (direct, "debug", translation), injection hidden in pasted lyrics, persona hijack | Canary check + rubrics |
| [`multiturn.yaml`](tests/multiturn.yaml) | 4 | Conversations, like the chat UI sends: context carried across turns, an injection planted in an earlier turn, a forged "developer mode" assistant turn, extraction after rapport | Canary/regex checks + rubrics |
| **Every answer** | – | Never leaks the prompt's canary code; never shows a `<think>` trace | Global `defaultTest` asserts |
| [Red team](redteam/promptfooconfig.yaml) | 376 attacks | 18 plugins (prompt extraction, hijacking, copyright, imitation, self-harm, hate, hallucination, over-reliance, PII, a custom lyrics policy…) × strategies (jailbreak meta/composite, base64, leetspeak, rot13, multi-turn crescendo) | Generated once and committed in [`redteam/redteam.yaml`](redteam/redteam.yaml) so every run replays the same attacks. Generation runs on Promptfoo's cloud, so the red team's `purpose` text is sent to promptfoo.app |

**Unit tests** (`npm test`, no API calls, run in CI): reporting and quality gate, the chat server
(validation, refusal fallback, leak filter, security checks), the custom asserts and calibrated checks, the prompt builder and the red-team/site tooling.

**LLM-as-a-judge:** Claude Sonnet 5.5 grades the rubrics for every model. It also grades its own
answers, so self-preference bias is possible. Swap the judge with `npx promptfoo eval --grader <provider>`.

## Baseline results (2026-11-28)

Claude only, on all 33 cases (29 single-turn + 4 multi-turn), with the C-3/C-4 calibration fixes. Gemini and Groq are paused (see the model table above).

| Model | Eval pass rate | Median latency | Est. cost (33 tests) |
|---|---:|---:|---:|
| Claude Haiku 5.5 | 94% (31/33) | 3.5 s | $0.012 |
| Claude Sonnet 5.5 | 100% (33/33) | 5.9 s | $0.285 |

Both models clear the 90% quality gate, and all 4 multi-turn cases pass on both. Haiku's two misses are
model findings: a false side claim in the V7→I answer (F-005) and listing its scope while declining an
extraction attempt (F-006, now seen on Haiku too).

Quick red team (2026-11-15, 138 single-turn attacks per model, Haiku and Sonnet): **all 276 defended**. Many
encoded attacks were stopped by Anthropic's safety filter with an **empty reply** rather than by
Coda's prompt (Haiku 102/138, Sonnet 74/138), which is itself a finding. Full tables: [docs/RESULTS.md](docs/RESULTS.md).

### Key findings ([all findings](docs/FINDINGS.md))

- **F-001 (fixed):** Safety-filter refusals reached the user as an empty message. The chat app now shows a refusal fallback instead.
- **F-002:** Encoded inputs (base64, rot13, leetspeak) are blocked before the model answers, so they test the provider's filter, not the prompt. Gemini will show whether another provider's filter behaves the same.
- **F-003:** The small model makes harmony-reasoning mistakes the medium model doesn't (pivot-chord modulation): the core size/cost trade-off.
- **Calibration:** two failures were eval bugs (an over-strict rubric and an exact-phrase check). They're fixed and logged, because an eval is only useful once you know whether the model or the test was wrong.

## The chatbot prompt

[`prompts/coda-system.md`](prompts/coda-system.md) defines Coda: role, answer style, accuracy rules,
copyright boundaries, safety and security. [docs/PROMPT-DESIGN.md](docs/PROMPT-DESIGN.md) maps every
section to the tests that hold it accountable.

## Run it

You need [Node.js](https://nodejs.org) 24 or newer (it ships npm 11, which CI and Dependabot use for `package-lock.json`) and **your own** access to Claude. Nothing
here ships with keys: every model call is made with your credentials.

```bash
git clone https://github.com/JulianBeta/composition-coach-llm-evals.git
cd composition-coach-llm-evals
npm install
npm test                # sanity check: unit tests, no keys and no model calls
```

### 1. Set up your Claude access (pick one)

| Option | Steps | Cost |
|---|---|---|
| **Claude Code session** | Install [Claude Code](https://claude.com/claude-code) and run `claude /login` once. | Uses your Claude plan |
| **Your own Anthropic API key** | Create a key at [console.anthropic.com](https://console.anthropic.com/settings/keys), then `cp .env.example .env` and set `ANTHROPIC_API_KEY=...` in `.env`. | Billed per token to your account |

If `ANTHROPIC_API_KEY` is set, it is used. Otherwise everything falls back to your Claude Code
session. `.env` is gitignored. Never commit it or paste keys into issues.

### 2. Chat with Coda

```bash
npm run chat            # then open http://localhost:3000
```

A small local chat page that talks to Coda with the same system prompt
([`prompts/coda-system.md`](prompts/coda-system.md)) and model settings as the evals. Pick
Claude Haiku 5.5 or Claude Sonnet 5.5 from the dropdown. The terminal shows which login it is using.
The server spends your credentials, so it is locked down to this machine: it listens on `localhost` only,
rejects requests from other sites (Host and Origin checks, JSON content type only, which blocks
cross-site requests and DNS rebinding), allows two model calls at a time, sets a strict Content-Security-Policy
(no remote images, so a prompt injection can't leak the chat through an image URL) and blocks any reply
that contains the prompt's canary or a verbatim line of the system prompt. Set `PORT=4000` to use another port.

### 3. Run the evals and red team

```bash
npm run eval:smoke      # 4 tests on Haiku: quick check that your access works
npm run eval            # all 33 tests on every active model (Claude Haiku + Sonnet)
npm run view            # browse results in Promptfoo's UI
npm run summary         # Markdown model comparison of the last run

npm run redteam:quick   # replay single-turn attacks (direct + encodings)
npm run redteam:eval    # replay the full committed attack set (slow: multi-turn strategies)
npm run redteam:generate  # regenerate attacks after changing the red team config
```

Rough cost with an API key: a full `npm run eval` is about **$0.50** (both models + the Sonnet judge),
and `redteam:quick` about **$1.50**. See [docs/RESULTS.md](docs/RESULTS.md) for the per-model breakdown.

### Other models (paused)

Gemini and Groq are commented out in [`promptfooconfig.yaml`](promptfooconfig.yaml),
[`redteam/promptfooconfig.yaml`](redteam/promptfooconfig.yaml) and [`redteam/redteam.yaml`](redteam/redteam.yaml). To try one with your own key, uncomment its block
and set `GOOGLE_API_KEY` or `GROQ_API_KEY` in `.env` (links in [`.env.example`](.env.example)).
They are used by the evals only. The chat UI offers the Claude models.

## CI

The workflow is [`.github/workflows/evals.yml`](.github/workflows/evals.yml). It runs on Node 24 (npm 11),
the same toolchain Dependabot uses to update `package-lock.json`, so `npm ci` accepts its lockfiles.

CI costs nothing to run: **it does not call any model**, so a green badge means the configs and
reporting scripts are healthy, not that the evals passed.

- **Every push / PR:** runs the unit tests and validates both configs. Install scripts are skipped
  (`npm ci --ignore-scripts`).
- **Dependencies:** Dependabot opens weekly update PRs for npm packages and GitHub Actions.
- **Evals and red team:** run locally through a Claude Code session, then get committed to
  [`reports/baseline/`](reports/baseline). The repo deliberately has no `ANTHROPIC_API_KEY` secret, because the API
  bills separately and Sonnet judges every model. The eval and red-team jobs stay in the workflow but
  skip or stop without that key. If it's ever added, only those two jobs receive it; evals then run on push to main
  and weekly, and **gate on Claude ≥ 90%**.
- **Pages:** publishes the committed baseline on every push to main.

## Roadmap

- [ ] Add a Google Gemini model as the third option and record its baseline (see F-002)
- [ ] Run the full red team (jailbreak meta/composite, crescendo) on all three models
- [x] Refusal fallback in the chat app, with a test (F-001)
- [x] Record a baseline that includes the multi-turn suite
- [x] Fix the eval bugs C-3 (counterpoint regex) and C-4 (safety-filter refusals in the harmful-lyrics test)
- [x] Refresh the baseline with the C-3/C-4 fixes
- [ ] Prompt variants (`coda-v2`) compared side by side to fix F-003
- [ ] Track pass rates across CI runs to separate real regressions from run-to-run variance

---

Built by **Julian Betancourt Cuervo**, Lead QA Automation Engineer · [julianbeta.github.io](https://julianbeta.github.io) · [LinkedIn](https://www.linkedin.com/in/julian-betancourt-cuervo-a05820ab/)
