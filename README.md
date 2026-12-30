# Taiyaar | तैयार

**Live demo:** https://taiyaar-web.onrender.com. Press **Try the demo**: no account needed. (The free server sleeps when idle, so the first visit can take about a minute.)

**Taiyaar is a voice-first co-founder that helps first-time founders borrow safely under PMEGP and Mudra, and grow.**

Built by **Team Shakshuka** (Sanika Bhoir and Shruti Jadhav, SPIT Mumbai) for the **GHCI 27 Hackathon, Problem Statement 1: Founder's Edge**.

<p>
  <img src="docs/screenshots/dashboard-hi.png" width="200" alt="Dashboard in Hindi: the verdict, the loan and the instalment">
  <img src="docs/screenshots/schemes-en.png" width="200" alt="Schemes for you: subsidy, own contribution and a portal notice">
  <img src="docs/screenshots/practice-en.png" width="200" alt="Interview practice with a rating and advice for each answer">
  <img src="docs/screenshots/growth-hi.png" width="200" alt="Growth in Hindi: 12-month and five-year projections">
</p>

## Why

A first-time founder is often told which scheme to apply for, but not whether she can afford the loan. The rules are in long English documents, and the bank asks questions she has never practised. Taiyaar works out the numbers before she borrows, says plainly when a loan is **not** safe, and prepares her for the bank in her own language, by voice.

## Features

- **Try the demo** in one click, with a fictional founder's business already filled in.

- **Register by voice, chat or form**, in Hindi or English. One sentence can fill several fields, and every amount is read back for a yes or no.
- **An honest verdict** on the loan, with stress tests: what if sales fall, or work starts late?
- **Scheme guidance with sources:** subsidy, eligibility checks, documents, and where to go, what to carry and what to say.
- **Quotation check** against her plan: missing items, higher prices, wrong totals.
- **Bank interview practice** with a rating and one tip for each answer.
- **Weekly growth check-ins** against the plan, with 12-month and 5-year projections.
- **PDF project report and handover brief** in the chosen language.

## Tech stack

| Part | Built with |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind |
| Backend | Node.js, Express, TypeScript |
| Database | MongoDB Atlas |
| AI | Groq LLM, Sarvam AI speech (speech to text and text to speech) |
| Scheme search | Multilingual embeddings (MiniLM) locally; a lighter keyword and letter-group search on the free server |
| Tests | Vitest, Playwright |

## Architecture

```
React app  →  Express API  →  Groq (language) · Sarvam AI (speech) · MongoDB Atlas (data)
              ├ Interview         ├ Finance engine
              ├ Scheme search     ├ Quotation check
              ├ Bank practice     ├ Weekly check-ins
              └ PDF reports       └ Rate limits
```

**AI talks, code counts.** All money maths (loan, instalment, subsidy, stress tests, projections) is deterministic, tested code. The AI understands what she says and finds the right rule; code states the facts. AI text containing a number that is not in the data is rejected. If the language model is unavailable, everything except reading quotation photos still works. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Run it locally

Requires Node 20+.

```bash
git clone https://github.com/sanikabhoir/taiyaar-ghci27.git
cd taiyaar-ghci27
npm install                 # npm workspaces: installs backend and frontend together
cp .env.example .env        # then fill in your own keys
npm run seed                # load the scheme documents into MongoDB
npm run dev                 # API on http://localhost:8080, app on http://localhost:5173
```

To run them separately: `npm run dev -w backend` and `npm run dev -w frontend`.

**Mock mode (no keys needed):** set `LLM_PROVIDER=mock`, `SPEECH_PROVIDER=mock` and `USE_MEMORY_DB=true` in `.env`. The tests always run this way.

| Setting | What to put |
|---|---|
| `MONGODB_URI` | Your MongoDB connection string, or set `USE_MEMORY_DB=true` for a throwaway local database |
| `JWT_SECRET` | A long random string (32+ characters); signs login tokens |
| `LLM_PROVIDER=grok` and `GROQ_API_KEY` | The Groq key. xAI also works, with `XAI_API_KEY` |
| `SPEECH_PROVIDER=sarvam` and `SARVAM_API_KEY` | Speech to text and text to speech |
| `VOICE_ENABLED` | `false` hides the microphone and Listen buttons |

| Command | What it does |
|---|---|
| `npm test` | Backend and frontend tests |
| `npm run check` | Lint, typecheck, tests, build |
| `npm run e2e` | Playwright journeys in Hindi and English (first: `npx playwright install chromium`) |
| `npm run a11y` | Lighthouse accessibility check of every page (last run: 100 on all 9) |
| `npm run build` | Production build of both parts |

To deploy, see [docs/DEPLOY.md](docs/DEPLOY.md) and [render.yaml](render.yaml).

## Please note

- This is a hackathon prototype. **All demo data is fictional**, and nothing has been validated with real founders or banks.
- PMEGP and Mudra rules were checked against the official documents on 30 December 2026, with page numbers in [schemes.yaml](backend/src/config/schemes.yaml). Rules can change. The interest rate, loan period and similar values are **planning assumptions**; the bank decides them.
- Never enter real Aadhaar, PAN or bank account numbers. The app does not ask for them.
- The AI runs on a free plan with a daily limit. After that, the app uses its built-in rules.
- What is real and what is simulated: [docs/SIMULATED_VS_REAL.md](docs/SIMULATED_VS_REAL.md).
