# Taiyaar architecture

Taiyaar is a MERN monorepo (npm workspaces):

- `frontend/`: React 19, TypeScript, Vite, Tailwind v4, React Router. A mobile-first website: login → dashboard → register (form or chat) → four sections.
- `backend/`: Express 5 and TypeScript, with Zod validating every input.
- MongoDB via Mongoose (`MONGODB_URI`, e.g. Atlas), or an in-memory server for tests and e2e.

```mermaid
flowchart LR
  subgraph Browser["Her phone (website, Hindi OR English)"]
    LOGIN[Login / sign up<br/>language switch]
    DASH[Dashboard<br/>register CTA → verdict + 4 cards]
    REG[Register: Form ⇄ Chat<br/>same profile]
    SEC[Schemes · Know your business · Growth · Interview practice · Profile]
    MIC[Hold-to-talk / play audio<br/>only if VOICE_ENABLED]
  end

  subgraph API["Express API :8080 (Zod-validated, JWT)"]
    AUTH[Auth<br/>scrypt passwords, HS256 JWT,<br/>owner check on every founder id]
    BIZ[Business profile<br/>form ⇄ interview state]
    INT[Chat interview<br/>Hindi number normaliser + read-back]
    ENG[[Finance engine<br/>pure TS, integer paise, no I/O<br/>verdict · stress · growth]]
    CHK{{generateChecked<br/>number validator + language check<br/>→ regenerate → template}}
    RAG[Scheme retrieval<br/>verbatim quotes + citations]
    QC[Quotation check<br/>manual entry / samples / photo if vision]
    OUT[Outputs<br/>bilingual PDFs (Hind font) · audio summary · to-do]
    REH[Interview practice]
    WK[Weekly check-ins]
    CFG[(schemes.yaml<br/>verified rules)]
  end

  subgraph Providers["Providers (env-selected)"]
    LLM[LLM: grok (xAI or Groq, OpenAI-compatible) · mock for tests]
    SPEECH[Speech: sarvam · mock for tests]
    EMB[Embeddings: MiniLM local · hash]
  end

  DB[(MongoDB<br/>users · interviews · project files<br/>check-ins · rehearsals · quotation results · scheme chunks)]

  LOGIN --> AUTH
  DASH & REG & SEC --> API
  MIC <--> SPEECH
  REG --> BIZ --> INT --> ENG
  CFG --> ENG & RAG
  ENG --> OUT & WK & REH & QC
  LLM --> CHK --> OUT & REH & WK & RAG
  INT --> LLM
  EMB --> RAG
  API --> DB
```

## App flow

1. **Try the demo** (`POST /api/auth/demo`) opens a private, filled-in copy of a fictional founder, deleted after a day. **Login / sign up** (`/api/auth/signup`, `/api/auth/login`) with a phone number or email and a password. The token is kept in `localStorage`; any 401 logs her out.
2. **Dashboard** (`/`). Until the business is registered it shows only the register button.
3. **Register** (`/register?mode=form|chat`). The form (`PUT /api/business/:fid`, draft or complete) and the chat (`/api/interview/...`) write the **same** `InterviewState.values`; switching continues from what is missing, and the form shows chat answers. Completing either builds the project file.
4. **Sections:** `/schemes`, `/business`, `/growth`, `/practice`, `/profile`. The top bar has these plus the language switch and logout.

## Language

- All UI strings live in `frontend/src/i18n/en.json` and `hi.json` (same keys). Tests check key parity, no Latin in Hindi except standard acronyms (PMEGP, EMI, FSSAI, PDF, Rs …), no Devanagari or romanised Hindi in English, and no hard-coded Devanagari in components.
- The language is saved on the user (`PATCH /api/me`) and sent with every request; the backend answers in it.
- Every LLM prompt carries `languageInstruction(lang)`. Every LLM text then goes through `languageProblems` (`backend/src/lib/lang.ts`): Hindi must be Devanagari (names she typed are allowed as written), English must have no Devanagari, romanised Hindi words, characters from other scripts (e.g. "。") or internal codes (e.g. `READY_WITH_SMALLER_LOAN`). A failing text is regenerated with the reason, then replaced by a template.
- Stored texts that she sees again are kept in both languages (`{hi, en}`), so switching language never shows a mixed page.

## Rules enforced in code

| Rule | Where |
|---|---|
| The AI never does arithmetic or invents numbers | Verdict, summary and scheme rules are written by code. `backend/src/llm/numberValidator.ts` and `checked.ts` check every remaining AI text against the engine's numbers; a failing text is regenerated, then replaced by a fixed one. |
| No invented scheme rules | `backend/src/rag/answer.ts`: only checked rules or word-for-word quotes with a page. Otherwise she is told to ask the DIC office. Eligibility checks run in the engine, before any AI. |
| Scheme values in one file | `backend/src/config/schemes.yaml`: each value has a `source`. PMEGP and Mudra rules are `verified: true` (checked on 30 December 2026) and give the page or question of the official document; planning assumptions stay `false`. Code reads values via `getConfig().v(...)`. |
| Sample data is labelled | `SimulatedBadge` on sample quotations and the "add sample weeks" check-ins. The API responses carry `simulated: true`. |
| Privacy and access | Passwords are scrypt-hashed; tokens are HS256 JWTs signed with `JWT_SECRET`. `requireOwnFounder` returns 403 for any founder id that is not hers. No Aadhaar, PAN or account fields exist. `DELETE /api/me` removes the account and every record and generated file. Quotation photos are not stored. |
| Keys | Read only from `.env` (gitignored). Never logged: the startup line shows provider names and the model id only; `npm run llm:models` prints model ids, never the key. |
| Mock mode for tests only | `LLM_PROVIDER=mock`, `SPEECH_PROVIDER=mock`, `EMBEDDING_PROVIDER=hash` and the in-memory MongoDB are forced by the Vitest, Playwright and a11y configs (keys blanked). Development uses the real providers. |
| LLM provider | `backend/src/llm/grok.ts`: one OpenAI-compatible client. The endpoint comes from the key (`XAI_API_KEY`/`GROK_API_KEY` → api.x.ai, `GROQ_API_KEY` → api.groq.com). The model is checked against `/models` at startup. Retries 429/503 honouring `retry-after` (capped); an empty reply is an error; gpt-oss models on Groq run with low reasoning effort. Vision only if `LLM_VISION_MODEL` is set. |
| Voice switch | `VOICE_ENABLED=false` makes `/api/speech/*` return 404 and hides every mic and play button. |

## Finance engine (`backend/src/engine`)

- Works in integer paise and rounds only for display.
- Computes:
  - EMI (`expm1` / `log1p` formula)
  - a schedule with an interest-only moratorium
  - five-year projections and DSCR
  - break-even
  - stress tests (sales 25% lower; a 3-month delay with a working-capital buffer)
  - eligibility, and benchmark flags.
- Verdict:
  - **READY**: all checks pass.
  - **READY_WITH_SMALLER_LOAN**: a binary search over project scale finds the largest passing loan, within ₹1,000 of the failing boundary.
  - **NOT_YET**: otherwise.
- Check-in status (`checkin.ts`) uses the same plan.

## Retrieval (`backend/src/rag`)

1. Documents listed in `data/schemes/sources.yaml` are extracted (PDF via unpdf, HTML).
2. They are chunked by heading, with page numbers.
3. Chunks are embedded with `Xenova/paraphrase-multilingual-MiniLM-L12-v2` (local, cached after the first download). When the model isn't cached, a lexical hash embedder is used.
4. Chunks and embeddings are stored in MongoDB.
5. Search ranks them in Node by 0.6 × cosine similarity + 0.4 × keyword overlap. `VECTOR_STORE=atlas` switches to MongoDB Atlas `$vectorSearch`; that path is untested.

**How a question is answered** (`answer.ts`, `context.ts`): the common questions (subsidy, pledging gold, land, family, waiting time, papers …) have checked rules, written by code with her own figures and the guideline page, and shown word for word. The AI only decides which rule or passage fits. Without AI, a keyword match does the same job, and a passage is quoted only if it clearly fits.

## When the AI is slow or used up

`llm/grok.ts` moves to the next model in `LLM_BACKUP_MODELS` when one is over its limit, and never waits more than a few seconds. If none is free, chat uses the rule-based reader, scheme questions use the keyword match, and practice shows the rule-based rating and tip. The verdict and summary do not need AI at all (`AI_REWRITES=false`).

## Start-up

The server opens its port first, so `/api/health` answers at once, then connects the database and loads the scheme documents.

## Ports

All ports are read from the environment:

| Service | Variable | Default |
|---|---|---|
| API | `API_PORT` | 8080 |
| Vite | `FRONTEND_PORT` | 5173 (proxies `/api`) |
| MongoDB | `MONGODB_PORT` | 27017 |

Port 5000 is never used. On Render the API listens on `PORT`.
