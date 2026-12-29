# Taiyaar build log

One entry per phase: what was built, which tests ran, what failed, how it was fixed.

---

## Migration: Python/FastAPI/Next.js/PostgreSQL → MERN (before any phase was completed)

**State of the old stack when the change of plan arrived.** No `BUILD_LOG.md` existed and **no phase was complete**:
Phase 0 was interrupted before `make check` was ever run. What existed:

| Old artifact | Has logic/tests? | Action |
|---|---|---|
| `backend/app/config/schemes.yaml` (all values `verified: false`, each with `source`) | config only | **Ported** unchanged to `backend/src/config/schemes.yaml` |
| `backend/app/settings.py`, `config/loader.py` | small, untested | **Ported** as `backend/src/settings.ts`, `backend/src/config/schemes.ts` |
| `backend/pyproject.toml`, empty `app/*/__init__.py`, Python venv | no | Deleted |
| `frontend/` (create-next-app boilerplate) | no | Deleted; replaced by Vite + React + TS |
| `data/schemes/mudra_faq.html` (official page downloaded from mudra.org.in/faq) | data | Kept |
| Research: Sarvam REST API (read from docs.sarvam.ai/llms.txt) | notes | Kept, used in Phase 3 |
| Research: PMEGP portal (kviconline.gov.in) does not resolve from this machine; FSSAI guidance PDF URLs 404 | notes | Kept, used in Phase 4 |

Because no old test existed, "port the tests" meant re-creating every test target in Vitest. The old
code was deleted at the start of the migration, not after a passing port, since there was nothing
with passing tests to compare against. New stack: npm workspaces (`backend`, `frontend`), Express + TS +
Zod, MongoDB + Mongoose, Vite + React + TS + Tailwind, Vitest / fast-check / Supertest / RTL / Playwright.

Ports: API 8080, web 5173, MongoDB 27017, all read from env (`API_PORT`, `FRONTEND_PORT`, `MONGODB_PORT`).

---

## Phase 0: Scaffold — DONE

**Built**
- Root `package.json` with npm workspaces and scripts `dev`, `test`, `e2e`, `seed`, `lint`, `typecheck`, `check`.
- Backend: Express app factory (`src/app.ts`), `/health`, Zod error middleware, settings from env,
  schemes.yaml loader, MongoDB connection (`MONGODB_URI`, or `USE_MEMORY_DB=true` for an embedded
  mongod when Docker is not installed).
- Frontend: Vite + React 19 + TS + Tailwind v4 + React Router, PWA manifest, Hindi (`lang="hi"`) home page,
  Vite proxy `/api` → `http://localhost:${API_PORT:-8080}`.
- `docker-compose.yml` (MongoDB 7 on `${MONGODB_PORT:-27017}`), `.env.example` (all keys optional, mock by default).
- Playwright config: starts the API (8080) and web (5173) in mock mode with a fresh embedded MongoDB.

**Tests run**
- Backend Vitest: `/health` (Supertest), default ports, every schemes.yaml leaf has `source` and `verified: false`.
- Frontend Vitest + RTL: home page renders.
- Playwright smoke: home page loads and `/health` returns ok.
- `npm run check` (eslint, tsc, backend coverage, frontend tests, production build): **pass**.

**Failures and fixes**
- `npm i` ERESOLVE: vitest 5 wants `@types/node` ≥ 22; pinned Vitest 3 (compatible with Vite 6).
- Docker is not installed on the build machine, so the docker-compose MongoDB could not be started here.
  Fix: `USE_MEMORY_DB=true` mode (mongodb-memory-server) for dev and e2e; API tests use an in-memory server.
  The docker-compose file is written but **untested on this machine**.
- macOS has no `timeout` command; ran Playwright without it.

---

## Phase 1: Finance engine — DONE

**Built** (`backend/src/engine/`, pure TypeScript, no I/O; config is read by `config/engineParams.ts` and passed in)
- Money is integer **paise** internally (`money.ts`); converted from rupees once at input, rounded to rupees only for display.
- `finance.ts`: project cost = capex + working capital (N months of raw material + wages + rent + utilities);
  means of finance by scheme/category/area from `schemes.yaml` (loan = remainder, so parts always sum exactly);
  reducing-balance EMI; month-by-month schedule with interest-only moratorium or none; monthly P&L;
  yearly projections with WDV depreciation and optional tax; DSCR per year, min and average;
  break-even units/day and units/day to cover costs + EMI.
- `stress.ts`: (a) 25% sales drop: does the surplus still cover the EMI, and the monthly shortfall;
  (b) 3 months of zero revenue with rent, utilities and loan payment due, against a cushion
  (the non-raw-material part of working capital): shortfall months.
- `eligibility.ts`: person checks (min age, PMEGP negative list), size checks (PMEGP project ceiling, Mudra limits, Tarun Plus repeat borrower).
- `verdict.ts`: READY / READY_WITH_SMALLER_LOAN (binary search over capex scale; capacity scales with capex) / NOT_YET; up to 3 ranked reasons with concrete fixes in Hindi and English.
- `benchmarks.ts` + `data/benchmarks/*.yaml`: outlier flags ("please double-check"), never blockers.
- `numbers.ts`: collects every number in the engine JSON (paise → rupees, rates → %) as the allowed set for the LLM number validator.
- Five personas in `data/personas/*.yaml` (sample data).

**Design decision:** added `monthlyHouseholdDrawings` (what the founder takes home). Without it, every
tailoring plan showed DSCR > 10, which no bank would believe. It is deducted before EMI coverage and break-even.

**Tests run** (`tests/engine/*.test.ts`, 40 engine tests)
- Hand-calculated EMI cases (checked against a 40-digit decimal calculation), schedule clears the loan exactly.
- fast-check properties: own + subsidy + loan = project cost; more realised sales never lowers DSCR
  (financing held fixed); higher rate never lowers EMI.
- DSCR on a hand-checkable example (1.6), working capital, capacity cap, tax.
- Verdicts for all five personas; Meena's smaller loan passes, the failing boundary fails, gap ≤ ₹1,000.
- Eligibility (age, negative list, project ceiling, Mudra limit, Tarun Plus), both stress tests, all reason kinds, benchmark flags.
- **Coverage `src/engine`: 100% lines, 96.8% branches** (threshold 95% enforced in `vitest.config.ts`).

**Failures and fixes**
- fast-check found that at a near-zero interest rate the textbook EMI formula lost precision, so EMI
  dropped *below* the zero-rate EMI. Fixed by computing `P·r / (1 − (1+r)^−n)` with `expm1`/`log1p`.
- My first "hand-calculated" value for ₹5 lakh @ 11% / 54 months (₹12,232.34) was wrong; recomputed with a
  40-digit decimal calculation (₹11,780.74). The engine was right; the test expectation was fixed.
- A reasons test used inputs that were not actually below break-even; replaced with a clearer case and a separate delay-only case.
- Initial persona numbers gave every plan READY; tuned persona inputs (and added drawings) until each persona hits its specified verdict for a stated reason.

---

## Phase 2: Interview and extraction — DONE

**Built**
- `src/lib/hindiNumbers.ts`: normaliser for Roman Hindi (1–99, sau/hazaar/lakh/crore, dedh, dhai,
  saadhe, paune, sava, aadha), Devanagari words and digits (NFC-normalised so nukta forms match), English words,
  `₹1,80,000`, `18k`, `Rs. 500/-`, ranges ("4-5", "10 se 12"). `strict` mode for the validator ignores
  ambiguous words ("do" = give, "saath" = with) unless they sit next to a multiplier. Yes/no detection.
- `src/llm/`: `LLMProvider` interface (`text`, `structured` with a Zod schema, `vision`), `MockLLM`
  (per-task deterministic handlers), Anthropic (`claude-opus-5-5`, low effort, `output_config.format`
  JSON schema from Zod, server-side refusal fallback) and Gemini (`responseJsonSchema`) providers,
  selected by `LLM_PROVIDER` and used only when their key is set.
- `src/llm/numberValidator.ts` + `checked.ts` (rule 1): extracts every number in LLM text and rejects any
  not in the engine's allowed set (plain roundings and small integers allowed); rejected drafts are
  regenerated with the offending numbers named, then a deterministic template is used.
- `src/interview/`: 24-field schema (profile, business, scheme, capex per business type + extra items,
  price, raw material, capacity, expected sales, monthly costs, household drawings, existing loans yes/no);
  state machine asks the next missing/low-confidence field; every number is read back
  ("Aapne kaha silai machine par ₹1,80,000 kharcha hoga. Sahi hai?") and stored only after yes;
  "nahi" re-asks, "nahi, chhattis" reads back the correction; low-confidence answers are re-asked
  and after two tries the founder is told she can type. A real-LLM number the founder never said is downgraded.
- Mock extraction = fixture file `data/fixtures/llm/interview_extract.json` then rule-based extractor.
- MongoDB persistence (Mongoose models + repository layer); API: `POST /api/founders` (consent required),
  `GET/DELETE /api/founders/:id` (delete my data), `POST /api/interview/:fid/start|answer|restart`,
  `GET /api/interview/:fid`; demo persona endpoints (marked `simulated: true`).
- Scripted Hindi answers for all five personas.

**Tests run**
- 41 normaliser phrasings + ranges, strict mode, yes/no (`tests/interview/hindiNumbers.test.ts`).
- Number validator: accepts engine numbers and roundings, rejects invented numbers (digits, Hindi words,
  Devanagari digits), regenerate-then-fallback (`tests/llm/numberValidator.test.ts`).
- State machine: each persona's script fills the schema, matches the persona project, and the engine gives
  the expected verdict from the interview output; state survives a JSON round-trip every turn (resume).
- Read-back: confirm, reject, correction, unclear reply, rupee formatting, resume on a pending read-back.
- Extraction with mock fixtures; LLM cross-check; privacy (no Aadhaar/PAN/account fields).
- Supertest + in-memory MongoDB: consent required, Zod validation, Meena's full interview over HTTP,
  stop-and-resume, delete my data, demo personas.
- All backend tests: 130 passed; engine coverage 100% lines.

**Failures and fixes**
- Privacy test flagged the existing-loans question because it said "do not share account numbers";
  reworded the warning to "ID numbers" so no question text mentions account numbers at all.
- ESLint `no-misleading-character-class` on a `ऀ-ॿ` range (contains combining marks);
  switched to `\p{Script=Devanagari}` with the `u` flag.
- `readonly` keyword arrays did not fit `Record<string, string[]>`; widened the type.

---

## Phase 3: Speech — DONE

**Built**
- `SpeechProvider` (`transcribe(audio, mime, lang)`, `synthesize(text, lang)` → WAV).
- `SarvamSpeech`, written from docs.sarvam.ai (read via `llms.txt`, not guessed): `POST /speech-to-text`
  multipart (`file`, `model=saaras:v4`, `mode=transcribe`, `language_code=hi-IN`), `POST /text-to-speech`
  JSON (`text` ≤ 2,500 chars, `language_code`, `model=bulbul:v3`, `speaker`, `output_audio_codec=wav`),
  header `api-subscription-key`; long text is chunked at sentence boundaries and the WAVs joined;
  "exceeds 30 seconds" maps to `too_long`.
- `MockSpeech`: fixture recordings (`data/fixtures/audio/*.wav`, hashed) → fixture transcripts; unknown
  audio → `unknown_audio` (UI asks her to type); synthesis = short quiet chime + silence (labelled "mock audio").
- API: `POST /api/speech/transcribe` (multer), `POST /api/speech/synthesize` (cached per provider+text).
- Frontend: Hindi-default i18n, `HoldToTalk` (hold-to-talk, tap-to-toggle, Enter/Space; visible "सुन रही हूँ…";
  29 s auto-stop; on failure the recording is kept and "फिर से भेजें" re-sends the same audio),
  `PlayButton` on every Taiyaar message, `TextFallback` always present, big हाँ/नहीं buttons for read-backs,
  bilingual consent screen, journey home, interview chat with a demo panel labelled Simulated,
  "delete my data" in the footer.

**Tests run**
- Provider contract tests (mock) + Sarvam request/response contract with a fake `fetch` (no network):
  endpoint, header, form fields, JSON body, chunking ≤ 2,500 chars, base64 decode, error mapping.
- WAV helpers; speech API (Supertest).
- RTL: record → listening → transcript; network failure → retry re-sends the same Blob; mock unknown audio;
  mic denied; playback success and retry; text fallback; bilingual consent; Hindi strings have no untranslated English.
- Playwright (mock mode): consent → typed answer → read-back → all sample answers → result link.

**Failures and fixes**
- `vi.stubGlobal("URL", {...URL})` dropped URL's static methods; assigned the stubs onto `URL` instead.
- `erasableSyntaxOnly` (Vite template) forbids constructor parameter properties; rewrote `ApiError`.
- **Real bug found by e2e:** the interview page crashed in Chromium 160 because `scrollIntoView()` now returns a
  Promise and my effect returned it (React treats a non-function return as an error). Wrapped it in braces.
- React StrictMode ran the start effect twice in dev, duplicating the first question; added a once-only guard.
- Ambiguous Playwright selector (summary and label share text); targeted `<summary>`.

## Phase 4 — Scheme retrieval with citations, eligibility, checklist (DONE)

**Built**
- Source documents: `data/schemes/sources.yaml` lists every document, with its official URL.
  - Downloaded: the official **MUDRA FAQ** page (mudra.org.in/faq).
  - Not available: the PMEGP guidelines and FAQ (kviconline.gov.in did not resolve from this machine) and the FSSAI guidance PDFs (their URLs returned 404).
  - **Nothing was invented** to replace them. `data/schemes/README.md` lists the files the team must add.
  - The API reports missing documents, and the schemes screen tells the founder to ask the DIC.
- `backend/src/rag/`:
  - `extract.ts` reads PDF pages with unpdf and HTML pages as text.
  - `chunk.ts` chunks by section heading and keeps page numbers.
  - `embed.ts` has two embedders:
    - MiniLM (`Xenova/paraphrase-multilingual-MiniLM-L12-v2`, local, cached under `backend/.cache/models`).
    - An offline hashed n-gram embedder, used for tests and when the model isn't cached (`EMBEDDING_PROVIDER=auto|minilm|hash`).
  - `store.ts` stores chunks and embeddings in MongoDB and blends cosine similarity (computed in Node) with keyword overlap. `VECTOR_STORE=atlas` switches to the Atlas `$vectorSearch` adapter.
  - `ingest.ts` covers `npm run seed`, and the server ingests at startup if the store is empty or was built with a different embedder.
- `rag/answer.ts`:
  1. The engine's hard eligibility checks run first, in code, and come back with the answer.
  2. Retrieval: below the relevance threshold the answer is exactly "Is sawaal ka jawab guideline mein nahi mila; DIC office se poochhein."
  3. The LLM is told to answer only from the numbered extracts and to quote one.
  4. Every answer is validated:
     - Every number must appear in the retrieved text (the shared number validator).
     - There must be a verbatim quote of at least 20 characters.
     - If either check fails, the extractive quote is used instead.
  5. Every answer carries its citations: document, section, page, URL and whether it is an official document.
  - In mock mode the answer is that extractive quote.
- `services/checklist.ts`: the document checklist and the "where to go / what to carry / what to say" to-do list, built from `schemes.yaml` (`documents`, `todo_steps`):
  - FSSAI appears only for food businesses.
  - EDP training appears only for PMEGP.
  - A category certificate is required only when a reserved social category is claimed.
- API:
  - `POST /api/schemes/ask` (Zod-validated)
  - `GET /api/schemes/checklist/:fid`
  - `GET /api/schemes/sources`
- Frontend `/schemes`:
  - Ask by voice or text, with sample questions in Hindi.
  - Every answer shows its source line; "not found" answers say we did not guess.
  - Shows the eligibility checks, the checklist, and a note about missing official documents.
  - Every message is playable as audio.

**Tests run**
- 15 hand-written questions on a self-generated **TEST FIXTURE PDF** (a fictional scheme, written by `tests/helpers/testPdf.ts`; it is not presented as real). Each must cite the right section and page and quote that section's text.
- No-answer path: 3 off-topic questions give the exact no-answer text and no citations.
- Grounding guards:
  - An answer with an invented "45 percent" is replaced.
  - An answer with no verbatim quote is replaced.
  - A grounded answer is kept.
- Official Mudra FAQ:
  - A Kishor-limit question gets the Shishu/Kishor/Tarun sentence with an official citation.
  - Devanagari questions (subsidy, security) get the matching Hindi text.
- Other:
  - Chunking and page numbers; HTML extraction.
  - `ingestAll` reports missing files; `ensureIngested` re-ingests when the embedder changes.
  - Eligibility (Rekha fails the age check).
  - Config rules carry a source and `verified: false`.
  - Checklist and to-do for Sunita (PMEGP food, OBC) and Lata (Mudra).
  - Schemes API (Supertest).
  - RTL: source shown on every answer; not-found path.
  - MiniLM (downloaded once on this machine; these tests skip on a fresh clone until `EMBEDDING_PROVIDER=minilm npm run seed` caches it):
    - The same 15 questions pass.
    - Devanagari questions retrieve the matching English section of the test PDF.
    - Off-topic questions still get the no-answer text.
- Backend total: 179 → 216 tests at the end of the phase, all passing; engine coverage is still 100% of lines.

**Failures and fixes**
- **Real bug:** `normalizeForMatch` kept only `\p{L}\p{N}`, which strips Devanagari vowel signs (`\p{M}`) and broke Hindi words apart. Hindi questions then matched nothing. Fixed by keeping `\p{M}`; added Hindi stop words; renamed the hash embedder `hash-ngram-512-v2` so stored vectors are rebuilt.
- Quotes started with the section heading ("MARGIN MONEY GRANT A margin…"). Headings are now stripped before quote selection.
- The category certificate was demanded for a general-category woman, because women are a PMEGP special category. It is now tied to a reserved social category only.
- MiniLM's first relevance rule (blended ≥ 0.42) rejected correct cross-language matches. Measured scores: on-topic Hindi ≥ 0.40, off-topic ≤ 0.27. The rule is now cosine ≥ 0.35, or keyword overlap with a blended score ≥ 0.3.
- `htmlToText` left spaces around line breaks and `\r`; normalised.
- Note on the official FAQ page: its Hindi translations are offset by one item from the English headings (for example, English Q19 is about subsidy, but the Hindi text under it is Q19 of a different list). Citations follow the page exactly as published.

## Phase 5 — Quotation photo check (DONE)

**Built**
- `backend/src/quotation/`:
  - `types.ts` (Zod extraction schema: vendor, date, lines, printed total).
  - `read.ts`:
    - Vision prompt: "copy what is printed; never calculate or guess"; unreadable → `readable:false`.
    - Mock vision maps each committed sample image's sha256 to its fixture extraction. Any other photo is "unreadable" in mock mode.
  - `compare.ts`: a deterministic comparison in integer paise, with no LLM. It checks for:
    - a missing item
    - a price more than 5% from the plan
    - line maths (quantity × rate ≠ amount)
    - a printed total that doesn't equal the sum of the lines
    - a quoted total more than 5% from the planned capex
    - items not in the plan
    - missing vendor name or date

    Hindi and English messages are built only from these numbers, and risks are listed first.
- Three SAMPLE quotations (`samples.ts`, rendered by `render.ts` with @napi-rs/canvas into `data/fixtures/quotations/*.png` by `npm run make-fixtures -w backend`):
  - Fictional vendors: "Namoona Silai Machine Bhandar", "Udaharan Traders", "Kalpit Machinery Mart".
  - Every image is stamped "SAMPLE - FICTIONAL VENDOR. Demo only. Not a real shop or quotation."
  - The three cases are: all items match; the embroidery machine is missing; the silai machine is 10% over plan and the printed total is wrong (₹5,40,000 vs ₹5,32,000).
- API:
  - `GET /api/quotation/samples` (`simulated:true`) and the sample images.
  - `POST /api/quotation/:fid` (multer; JPEG/PNG/WebP only).
  - `POST /api/quotation/:fid/sample/:sid`.
  - `GET /api/quotation/:fid`.
  - **The photo is never stored**: only the extraction and the result.
- `services/projectFile.createSampleFounder(persona)`: a founder marked `isSample`, with a file built straight from a persona (used by tests and later phases).
- Frontend `/quotation`:
  - A big camera button (`capture="environment"`) and the note "photo is not stored".
  - Sample quotations inside a dashed box labelled Simulated / नमूना ("these shops are fictional").
  - Findings coloured by severity, each playable as audio, and a plan-vs-quotation table.

**Tests run**
- Name matching and aliases (silai = sewing, embroidery).
- Each of the 3 samples gives its expected findings, including exact Hindi amounts and percentages.
- Tolerance edges: 4.1% is not flagged, 5.5% is; cheaper prices are reported as "kam" (less).
- Line maths, extra items, missing vendor details, and an info-only result counting as ok.
- An unreadable photo asks for a better one.
- Every number in a Hindi message comes from the plan or the quotation.
- A fast-check property: a quotation that copies the plan is always ok.
- The committed PNGs equal a fresh render (byte hash); mock vision reads them.
- API (Supertest): samples are labelled simulated; sample check; photo upload; 415 for non-images; 400 with no file; 404 with no project file; no image data stored.
- RTL: Simulated badges, a Hindi finding, the comparison table, camera capture attribute, and the interview-first gate.

**Failures and fixes**
- First render: the stamp text overflowed its box and the Amount column touched the right edge. Checked visually and adjusted.
- One test expected `total_vs_plan` for a 3.1% difference, which is within tolerance. The test was wrong, not the code.

## Phase 6 — Outputs: PDF report, Hindi audio summary, to-do list, handover brief (DONE)

**Built**
- `outputs/facts.ts`:
  - `chosenEvaluation()`: the suggested plan if she chose it, otherwise the full plan.
  - `keyFacts()`: engine numbers rounded for display only.
  - `allowedNumbers()`: the engine JSON plus numbers inside engine-written reason texts.
- `outputs/report.ts`: English project report (pdfkit, built-in Helvetica, "Rs" instead of ₹). Contents:
  - Cover; 1. profile; 2. cost of project; 3. means of finance and loan terms; 4. operating assumptions; 5. five-year projections; 6. DSCR; 7. break-even; 8. stress tests; 9. assumptions with their schemes.yaml source and "verified: no".
  - Disclaimer on every page; a "SAMPLE DATA" banner for sample founders.
  - If she chose the smaller loan, the cover says so (equipment at x% of the list, loan y instead of z).
- `outputs/brief.ts`: one-page English handover brief for the helper or bank officer. It has the readiness verdict, key figures, open points from the engine, quotation status, rehearsal status, documents and next steps.
- `outputs/explain.ts`: two Hindi (Roman script) texts:
  - The verdict explanation.
  - The **audio summary**, 125–205 words, about 60–90 seconds at 2.2 words per second.

  Both go through `generateChecked` with the engine's allowed numbers; the summary also has a word-count rule (a new `accept` hook in `generateChecked`). Deterministic templates are the fallback, and also the mock output. The DSCR threshold in the summary is read from schemes.yaml.
- Audio: the summary is synthesised by the speech provider (Sarvam bulbul or the mock chime) and cached under `backend/output/<founder>/`. "Delete my data" removes it.
- API:
  - `GET /api/project/:fid` (verdict, facts, validated explanation)
  - `POST /api/project/:fid/plan` (full or suggested; returns 409 when there is no smaller plan)
  - `GET /api/outputs/:fid/{report.pdf, brief.pdf, summary, summary.wav, todo}`
- `services/projectFile.createSampleFounder()` and `founders.get` now count a project file as "interview done".
- Frontend:
  - `/result`: verdict card with explanation and audio, the smaller/full loan choice, figure tiles, reasons with "what to do", benchmark flags.
  - `/documents`: audio player plus text, Hindi to-do (where to go / what to carry / what to say, each playable), PDF links, and **WhatsApp and bank-submission buttons labelled Simulated** that say "nothing was sent".

**Tests run**
- For **every persona**, and both plans for Meena:
  - The report generates, has all 9 sections, and has no broken glyphs.
  - **Every number in the extracted PDF text is an engine number, a scheme config value or the date.**
  - Loan, EMI, DSCR and yearly sales appear exactly as computed.
  - The brief is exactly 1 page and also passes the number check.
- The audio summary template is 60–90 s for every persona and passes the validator.
- **The validator blocks a wrong LLM summary** (₹2,73,519 / ₹6,321 are not in the engine) and falls back to the template.
- A too-short summary is rejected; a correct one is kept.
- Verdict explanations for all 5 personas use only engine numbers; an invented ₹9,99,999 is blocked.
- API: result, plan switch, 409, PDFs served as `%PDF-`, summary text, WAV audio, to-do list, 404.
- RTL:
  - Result page: verdict, explanation, figures, choosing the smaller loan.
  - Documents page: to-do fields, PDF link, Simulated send buttons.

**Failures and fixes**
- **Real bug (found by the PDF number test):** losses are negative in the engine ("-1,08,082"), but the extracted text, like any human-facing text, drops the sign. The validator now also allows the absolute value of engine numbers. A regression test was added.
- **Real bug (found by checking the extracted text):** engine reason texts contain "₹", which built-in PDF fonts cannot draw (it showed as "¹"). PDFs now write "Rs ".
- The summary template ran to 206–219 words (over 90 s) for three personas; the wording was tightened.
- The first "wrong summary" test used ₹2,50,000, which really is an engine number (Meena's embroidery machine), so the validator correctly let it through. The test now uses numbers that are truly absent.
- A test read `leaves()` as objects, but it returns `[path, leaf]` tuples.
- The template hard-coded the DSCR minimum (1.25). It is now read from schemes.yaml (rule 3).

## Phase 7 — Bank rehearsal (DONE)

**Built**
- `data/rehearsal/questions.yaml`: 8 loan-officer questions:
  - business and customers, loan amount and use, own contribution, daily sales, EMI, what if sales drop, experience, existing loans.
  - Each has the figures it expects (keys into the engine facts), expected keywords, risky phrases, and **one tip per rating**.
- `rehearsal/evaluate.ts`: a **rule-based** rating, with no LLM:
  - **risky**: a risky phrase ("subsidy se bharenge", "pata nahi"…) or an amount that contradicts her file (more than 10% off).
  - **clear**: the expected figure is stated (Hindi number words are parsed), a keyword is present, and the answer is long enough.
  - **needs more detail**: anything else.
  - Tips are filled with her own engine figures.
- `rehearsal/flow.ts`: the LLM only rephrases the officer's question and words the feedback; both are number-validated, with the rule-based tip as fallback.
- API: `POST /api/rehearsal/:fid/{start, answer, demo-answer (Simulated, persona answers), restart}`, `GET /api/rehearsal/:fid`. The handover brief includes the rehearsal summary.
- Meena's persona has 8 SAMPLE answers (one deliberately risky: "Kisht subsidy se bhar denge").
- Frontend `/rehearsal`:
  - The officer's question shown and playable.
  - Answer by voice or text.
  - A coloured rating (साफ़ जवाब / थोड़ा और बताइए / जोखिम वाला जवाब, i.e. clear / needs more detail / risky) with one tip, playable.
  - A summary at the end and "practise again".
  - A demo sample-answer button labelled Simulated.

**Tests run**
- The bank has 6–8 questions, each with three tips.
- Meena's 8 sample answers rate exactly clear, clear, needs detail, clear, risky, clear, clear, clear.
- "Do lakh gyarah hazaar" matches a loan of ₹2,11,478; "paanch lakh" is risky and the tip quotes ₹2,11,478.
- Other rules: no amount → needs detail; risky phrases are caught; short answers are not clear.
- Full flow: one feedback per answer, summary, an error after finishing. LLM feedback with an invented number is replaced.
- API (Supertest): start, 8 simulated answers, done, 409s, restart, typed answer; the brief shows "6 clear".
- RTL: question counter, typed answer, rating and tip shown, next question.

**Failures and fixes**
- None in the rules on the first run. The frontend test had an implicit-`any` type error, which was fixed.

## Phase 8 — 90-day weekly check-ins (DONE)

**Built**
- `engine/checkin.ts` (pure, paise):
  - Expected weekly units = units/day × working days/month ÷ (52/12).
  - The rolling average of the last `rolling_weeks` (3) weeks is projected to a month: profit = contribution × units − fixed costs − household drawings, compared with the full EMI.
  - Status:
    - **at risk**: rolling sales < 70% of plan, or EMI cover < 1.0
    - **watch**: rolling sales < 90%, or EMI cover < 1.2
    - **on track**: otherwise.

    All thresholds come from `schemes.yaml › checkin_thresholds` (`verified: false`).
- `data/checkins/fixes.yaml`:
  - Problems she can report (Devanagari labels).
  - A **rule-based fix list**, one fix per check-in: a problem-specific fix first, otherwise the fix for the status.
- `data/checkins/demo_series.yaml`: a SAMPLE 12-week series, stored as ratios of the plan's expected weekly sales so it fits any plan.
- `checkins/service.ts`: evaluates a week, picks the fix, and writes the Hindi note from a template. The LLM may reword it (`checkin.fix`), but every number is validated.
- API:
  - `GET /api/checkins/:fid`
  - `POST /api/checkins/:fid` (her real weekly entry; 13 weeks max, about 90 days)
  - `POST /api/checkins/:fid/simulate {toWeek}` (**Simulated** time skip that fills missing weeks; her real weeks are kept)
  - `POST /api/checkins/:fid/reset`
  - `POST /api/util/parse-number` (voice → number with the Hindi normaliser)
- Frontend `/checkins`:
  - A weekly timeline with coloured status chips (सही चल रहा है / ध्यान दें / ख़तरा, i.e. on track / watch / at risk), the Hindi note with audio, and a Simulated badge on simulated weeks.
  - The weekly form: count by keyboard or voice; days worked and problem as big buttons.
  - "समय आगे बढ़ाएँ (डेमो)" (skip ahead in time, demo) with a week selector, labelled Simulated.

**Tests run**
- Engine:
  - Expected weekly units.
  - On plan: on track, and projected profit equals the plan's surplus.
  - The rolling window, and the watch / at-risk thresholds.
  - EMI cover alone can trigger watch or at risk.
  - Edge cases.
  - A **fast-check property**: selling more never makes the status worse.
- **Meena's 12-week series: on track for weeks 1–4, watch in week 5, first AT RISK in week 6, on track again by week 12.**
- Week 6 gives exactly one fix, for the reported problem (machine breakdown).
- Fix ordering; an invented number in the LLM wording is blocked.
- API (Supertest): real entry, 400 on bad input, simulate to week 6 keeps her real week 1, at risk in week 6, reset, 409 after 13 weeks, 404 without a file; the parse-number utility.
- RTL: status chips, Simulated badges, simulate control, saving a week.

**Failures and fixes**
- One test formatted the EMI from paise with decimals, while the code rounds to whole rupees. The test was wrong.

## Phase 9 — Helper dashboard (DONE)

**Built**
- `lib/helperAuth.ts`: **demo-only** login.
  - One username and password from `.env` (`HELPER_DEMO_USER` / `HELPER_DEMO_PASSWORD`, defaults `helper` / `demo1234`), compared in constant time.
  - An HMAC-SHA256 signed bearer token (`SECRET_KEY`) that expires after 8 hours.
  - `requireHelper` middleware.
- API:
  - `POST /api/helper/login`
  - `GET /api/helper/founders`: name, sample flag, business and scheme, readiness, loan and EMI, latest check-in status, rehearsal counts, quotation status.
  - `GET /api/helper/founders/:id`: key figures, open points, every check-in with its fix, quotation findings, brief and report links.
  - `POST /api/helper/demo-founders`: **Simulated**; adds the 5 sample personas.
- Frontend `/helper` (English, as allowed by the spec):
  - A login page with a "Demo login only… not secure enough for real use" banner.
  - A founders table with status chips and Sample/Simulated badges, and a detail panel with PDF links.
- The dashboard shows only what the file stores: no ID or account numbers exist anywhere.

**Tests run**
- Login: wrong password 401, bad input 400; the token verifies.
- Tampered, malformed and expired tokens are rejected; every helper route returns 401 without a token.
- Meena's row shows `READY_WITH_SMALLER_LOAN`, ₹2,11,478, check-in week 6 `at_risk` (simulated) and a sample quotation mismatch. The detail view has 6 check-ins with fixes and the brief link.
- The 5 sample founders get the expected verdicts.
- A founder without a file is still listed.
- RTL: demo banner, login, row content, detail panel, wrong-password message.

**Failures and fixes**
- None.

## Phase 10 — End-to-end, accessibility, docs (DONE)

**Built**
- `e2e/journey.spec.ts` (Playwright, Pixel 7, hi-IN, mock mode, in-memory DB).
- **Meena's full journey:**
  1. Consent, then interview with sample answers.
  2. READY_WITH_SMALLER_LOAN; she chooses ₹2,11,478.
  3. Mudra FAQ answer with an official citation; an off-topic question gets the no-answer text.
  4. Sample quotation 2 shows the missing embroidery machine.
  5. Documents: to-do list, report and brief PDFs, summary WAV, Simulated WhatsApp.
  6. 8 rehearsal answers (1 risky).
  7. Simulated weeks up to 6: week 6 is at risk.
  8. The helper login sees Meena at risk.
  9. "Delete my data", after which the API returns 404.
- **Sunita → READY** and **Farah → NOT_YET** (reasons, what to do, benchmark flag).
- `npm run a11y` (`scripts/a11y.mjs`):
  - Starts mock servers and a sample founder with data on every screen.
  - Runs Lighthouse (accessibility, mobile) on all 10 pages, sharing storage with Playwright's Chromium.
  - Fails below 90.
- Docs: `README.md` (setup in 6 commands), `docs/ARCHITECTURE.md` (Mermaid), `docs/SIMULATED_VS_REAL.md`, `docs/DEMO_SCRIPT.md`.

**Tests run**
- `npm run check`: lint, typecheck, 266 backend tests (engine coverage 100% lines, 97.3% branches; all files 98% lines), 20 frontend tests, build. Passes.
- `npm run e2e`: 4 passed.
- `npm run a11y`: every page scored 100.
  - To confirm Lighthouse audited real content, not loading states, screenshots were taken in the same session. The result page shows the verdict and figures; the check-ins page shows 6 weeks.
- Port audit: `grep -rn 5000` over the repo (excluding node_modules). All matches are rupee amounts, test values or a 5,000-character text limit. **None is a port.** The ports are API 8080, Vite 5173 and MongoDB 27017, all from env.
- **Fresh-clone test:**
  - Exactly the files git would include (185, respecting `.gitignore`) were copied into a clean folder.
  - `npm install`, `.env` from `.env.example` (with `USE_MEMORY_DB=true`), `npm run seed`, `npm run dev`: health OK, proxy OK, app 200.
  - `npm run check` and `npm run e2e` both passed there; the 3 MiniLM tests skip because the model isn't cached in a fresh clone.

**Failures and fixes**
- E2E: the interview stores the extra item as "Embroidery Machine"; the test now matches case-insensitively.
- Lighthouse's `final-screenshot` is not collected for the accessibility-only category, so Playwright screenshots in the same browser profile are used instead.
- Killing `npm run dev` with `pkill` (instead of Ctrl-C) can leave the in-memory `mongod` running. This is noted in the risks.

## Final self-review

| Item | Status |
|---|---|
| All tests pass; engine coverage ≥ 95% | Yes: 266 backend + 20 frontend + 4 e2e; engine 100% lines / 97.3% branches |
| Meena's demo offline in mock mode | Yes (e2e, in-memory DB, no network) |
| No unvalidated numbers in LLM text | Every founder-facing LLM text goes through `generateChecked`. Structured calls (interview extraction, quotation read) return data that code then checks. |
| Every scheme answer has a source or says none was found | Yes (tested on the 15-question fixture, the Mudra FAQ, and the no-answer path) |
| Simulated badges where they apply | Sample personas, demo panels, sample quotations, check-in time skip, WhatsApp, bank submission, helper sample founders |
| No Aadhaar, PAN or account fields | None exist; tested in the interview and helper APIs |
| No untranslated English on founder screens | UI strings tested. Scheme quotes from the English FAQ stay English on purpose (verbatim quotes). |
| `schemes.yaml` all `verified: false`; README tells the team to verify | Yes (55 leaves) |
| Setup works from a fresh clone | Yes (see above) |

---

# Redesign (December 2026): website + dashboard, full Hindi OR full English, Grok provider

The backend logic stayed: finance engine, scheme retrieval, quotation compare, rehearsal, check-ins and PDFs. What changed is the structure, the language handling and the providers.

## What was built

- **Accounts:** sign up / log in with a phone number or email and a password. Passwords are scrypt-hashed and tokens are HS256 JWTs (`JWT_SECRET`). Users are stored in `MONGODB_URI` (Atlas verified live). Every founder-scoped route checks ownership (403). The language is saved per user (`PATCH /api/me`). `DELETE /api/me` removes everything.
- **Website flow:**
  - Login, then a dashboard that shows "register your business" until she has registered.
  - Registration by **form** (7 validated sections) **or** the existing **chat**. Both write the same profile, so she can switch and edit later.
  - Then 4 sections: Schemes, Know your business, Growth, Interview practice. Profile has the language setting and account deletion.
  - Top bar: the sections, the language switch and logout. Mobile-first with large buttons.
- **Growth:**
  - New engine function `growthInRupees` (monthly cash for the loan term, yearly sales/profit/DSCR).
  - Charts are single-series column charts: palette validated with the dataviz validator, a dashed plan line, a tooltip on hover/focus, a table view, and they render at real pixel width.
  - Weekly check-ins show the status and one fix.
- **Language:**
  - All UI strings are in `frontend/src/i18n/en.json` / `hi.json` (280 keys).
  - Backend texts are stored in both languages. PDFs are bilingual, using the Hind font for Devanagari.
  - `languageProblems` + `generateChecked` reject and regenerate impure AI replies (romanised Hindi, Devanagari in English, other scripts, internal codes). Names she typed are allowed as written.
- **Provider:**
  - `backend/src/llm/grok.ts` is one OpenAI-compatible client. `XAI_API_KEY`/`GROK_API_KEY` → `https://api.x.ai/v1`; `GROQ_API_KEY` → `https://api.groq.com/openai/v1`.
  - The model is chosen from the endpoint's real `/models` list (`npm run llm:models -w backend`). The Groq key lists: allam-2-7b, openai/gpt-oss-120b, openai/gpt-oss-20b, gpt-oss-safeguard-20b, qwen/qwen3.8-27b, llama-prompt-guard, orpheus TTS and whisper models. **`openai/gpt-oss-120b` is pinned in `.env`.**
  - **No vision model is available**, so photo quotations are off (501 `photo_not_supported`). She enters the quotation manually (`POST /api/quotation/:fid/manual`), and the UI says why.
  - Mock providers remain, for automated tests only.

## Removed (approved by the user)

Backend:
- `src/api/demo.ts` (demo fill endpoints)
- `src/api/founders.ts` (replaced by `/api/me` and `/api/business`)
- `src/api/helper.ts`, `src/lib/helperAuth.ts` (helper dashboard with its shared demo password)
- `src/llm/anthropic.ts`, `src/llm/gemini.ts` (replaced by `grok.ts`)
- `tests/api/interview.api.test.ts` (replaced by `tests/api/app.api.test.ts`)
- `tests/helper/helper.test.ts`
- the rehearsal `demo-answer` endpoint
- npm packages `@anthropic-ai/sdk`, `@google/genai`
- `.env` lines `ANTHROPIC_*`, `GEMINI_*`, `HELPER_*`

Frontend:
- `src/App.test.tsx`
- `src/components/DemoPanel.tsx`, `NeedsFile.tsx`, `SimulatedBadge.tsx` (now part of `ui.tsx`), `speech.test.tsx`
- `src/lib/strings.ts`, `strings.test.ts` (replaced by the i18n JSON files), `useFounder.ts` (replaced by `session.tsx`)
- `src/pages/ConsentPage`, `HomePage`, `InterviewPage`, `ResultPage`, `QuotationPage` (+test), `DocumentsPage`, `RehearsalPage`, `CheckinsPage`, `HelperPage` (+test), `SchemesPage.test`, `journey.test.tsx`
  - `SchemesPage.tsx` was rewritten.
  - The others were folded into `DashboardPage`, `RegisterPage`, `BusinessPage`, `GrowthPage`, `PracticePage` and `ProfilePage`.

E2E:
- `e2e/smoke.spec.ts`
- the old `journey.spec.ts`, rewritten for the new flow

## Voice debugging (real Sarvam key)

Root causes of the voice failures:
1. **The provider was mock in development**, so the real Sarvam path never ran. Fixed: `SPEECH_PROVIDER=sarvam`.
2. **MIME type rejected:**
   - Chrome sends `audio/webm;codecs=opus`, which Sarvam rejects.
   - Fixed: `sttMimeType()` strips codec parameters and maps to accepted types (`video/mp4` → `audio/mp4`, unknown → octet-stream). The browser also sends the base type.
3. **An empty transcript was silently ignored.** It is now a `no_speech` error (422), and the UI tells her to try again or type.
4. **The microphone needs a secure context** (`localhost` or HTTPS). The UI now says so, and explains a denied microphone.
5. **An undecodable recording returned 502:**
   - Sarvam returns 400 "Failed to read the file".
   - Fixed: it is now `unknown_audio` (422, "could not hear you").

Live results:
- TTS Hindi and English return 200 (WAV).
- STT round trip is exact:
  - "मेरी दुकान का किराया 3000 रुपये है।"
  - "My shop rent is 3000 rupees."
- **Voice works, so `VOICE_ENABLED=true`.** `VOICE_ENABLED=false` hides every mic and play button, and `/api/speech` returns 404.

## Live run with the real LLM (Groq, gpt-oss-120b): failures and fixes

These problems only showed with the real model:

| Failure | Fix |
|---|---|
| Hindi scheme answer ended with the Chinese full stop "。" | `languageProblems` rejects characters from other scripts and CJK punctuation |
| English explanation repeated the code `READY_WITH_SMALLER_LOAN` | The prompt gets a readable verdict; codes like `A_B` are rejected |
| Amounts written "Rs 371400" | The prompt asks for Indian grouping (Rs 3,71,400) |
| Audio summaries and some answers fell back to templates: HTTP 429 (Groq free tier, 8,000 tokens/minute) and empty replies from the reasoning model | Retry on 429/503 honouring `retry-after` (capped at 8 s, 2 retries); an empty reply counts as a failure; gpt-oss on Groq is sent `reasoning_effort: "low", include_reasoning: false` |

Rerun after the fixes: every text was produced by the model, with no fallback and clean language checks.
- Explanation, scheme answer, rehearsal feedback and audio summary: Hindi and English.
- Check-in fix.
- Manual quotation mismatch.
- Hindi PDF.

## Other fixes

- `extractNumbers` read "200 एक" as 201. It now flushes after a hundred-plus value when no multiplier follows.
- The read-back for a Latin-script extra item in Hindi is now "यह सामान" (no Latin in Hindi).
- The form did not accept empty `activity` / `education`. They are now optional.
- Mongoose `new: true` was deprecated. It is now `returnDocument: "after"`.

## Security note

**`.env.example` contained a real-looking Sarvam API key.** It was replaced with an empty value, and no other copy is in the repo. **If that file was ever shared or committed, rotate the Sarvam key.** `.env` is gitignored. Keys are never logged: the startup line shows provider names and the model id only.

## Tests

- **Backend:** 326 Vitest tests, all passing, covering:
  - auth and JWT, ownership 403, form ↔ chat sharing
  - language purity (romanised Hindi reply rejected and regenerated; other scripts and codes rejected)
  - the Grok client with a fake fetch (retry, empty reply, reasoning options)
  - Sarvam MIME handling and error mapping
  - bilingual outputs and PDFs
- **Frontend:** 20 tests (i18n key parity, Hindi without Latin except acronyms, English without Devanagari or romanised Hindi, no hard-coded Devanagari in components, pages, components).
- **E2E (Playwright, Pixel 7):**
  - Hindi and English: sign up → form registration → dashboard → all 4 sections. The page text is checked for language purity, and language persistence is tested.
  - Hindi chat registration.
- **a11y:** Lighthouse accessibility 100 on all 9 pages.

## Still not done / known limits

- No vision model on the configured endpoint, so quotation photos are off. Manual entry works.
- Groq free-tier rate limits can still cause template fallbacks under bursts of requests.
- PMEGP guidelines, PMEGP FAQ and FSSAI guidance are still missing from `data/schemes/`.
- All scheme values are `verified: false`.

---

# Bug fixes (December 2026): chat loop, scheme context, check-ins, chat scrolling, input clearing

Each bug got a failing test first, then the fix; the test then passed.

## 1. Registration chat loop

- **Cause:** the real model extracted "no" as `false`, which was not treated as "list finished". It was read back as ₹0 and "yes" stored a `false` item, so the list question never ended.
- **Fix** (`backend/src/interview/flow.ts`, `ruleExtract.ts`):
  - "List finished" words (no, none, nothing, that's all, nahi, नहीं, बस, कुछ नहीं, …) are detected before the LLM is called.
  - `false` also ends the list.
  - ₹0 or prices below ₹100 for machines and equipment are rejected and the real price is asked.
  - "Not needed" skips a standard machine without a ₹0 read-back.
  - After each item the chat lists what has been added so far, then asks with different words.
- **Off-script questions** get a short answer and say what is still needed.
- **Repeats:**
  - A question is shown at most twice word for word.
  - The second miss offers **skip this question** or **fill it in the form** (link to that input).
  - Required answers that were skipped are asked for in the form at the end.
- **Found in the live browser check:** the real model returns amounts as text ("50000", "₹44,000"). This gave ₹NaN read-backs, and such numbers bypassed the "number she said" safety check. Amounts given as text are now converted to numbers before that check.

## 2. Scheme questions use her context

- **Context passed with each question:** her profile, the scheme on her page (and eligibility), and the last 3 questions and answers in the box.
- **Scheme resolution:** the question is resolved to a scheme (named > "the scheme you suggested" > last one discussed > the one on her page) and rewritten into a standalone query.
- **Search scope:** only that scheme's documents are searched. If none are loaded (PMEGP today), the answer comes from `schemes.yaml`, labelled "From scheme settings (not yet verified against the official document)", or says the guideline is not loaded. It never answers about another scheme.
- **Sources:** each source is listed once per document, with its sections and pages merged.

## 3. Weekly check-ins

- **Weekly plan** = planned units per day × days worked that week. The chart shows sales and a per-week plan marker in the same unit.
- **Status** comes from the last 3 weeks (or fewer):
  - Above plan: at least 110% of plan.
  - On track: 90–110%.
  - Watch: 70–90%, a thin EMI margin, or one very low week.
  - At risk: below 70%, or the projected surplus does not cover the EMI.
  - Thresholds are in `schemes.yaml`.
- **Monthly surplus** is projected from the rolling average only.
- **Suggestions** (`data/checkins/fixes.yaml`):
  - Growth tips when above plan or on track.
  - A fix for her chosen problem on Watch (a "price" problem was added).
  - The bank branch only when At risk.
  - Consecutive weeks get different advice unless the status and problem are unchanged; then it says "Same advice as last week".
- **The note** no longer contains the suggestion, so it is shown once.

## 4. Chat page jumped while typing

- **Cause:** `scrollIntoView` on every message scrolled the page as well as the log. The input was also disabled while waiting for a reply, so it lost focus.
- **Fix:**
  - Only the chat log scrolls, and only when a message is added (ref on the last message).
  - The input stays enabled and pinned at the bottom of the chat card, with focus kept, also after Yes/No.
  - A load that finishes after she has sent something no longer overwrites the log.
  - Fixed a sideways overflow of the mic button on phones.

## 5. Inputs clear after a successful submit

- **Cleared after success, with the cursor returned:** chat box, scheme question box, check-in fields (units, problem), rehearsal answer, quotation entry.
- **On failure:** the text is kept and an error is shown.
- **Registration form:** keeps her values and shows "Saved" after an edit. "Add item" moves the cursor to the new row.

## Tests

- Backend: new `tests/interview/listAndRepeat.test.ts`, `tests/rag/context.test.ts`, `tests/checkins/statusAndAdvice.test.ts`; check-in tests updated to the new rules.
- Frontend: new `src/pages/inputs.test.tsx`.
- E2E: two new chat tests ("no" ends the equipment list; typing never scrolls, the input stays in view).

## Found during the live browser check (real Groq + Atlas)

- The real model returns numbers as text ("50000"). The chat showed ₹NaN, and the "said number" safety check was skipped. `extractField` now turns text into a number before the check (tests: "numbers come back as text" in `listAndRepeat.test.ts`).
- In StrictMode, the second load of the chat overwrote the first message. Added an epoch guard in `ChatRegister`.
- The mic row made the page overflow sideways on small screens. Fixed with `min-w-0`.
- After a Yes/No button the input lost focus. It is refocused now.
- Scheme search used the standalone query, and its profile words pulled eligibility text. Search now uses "<scheme name> + question"; the standalone query is still returned for display (test: Mudra answer mentions Kishor).
- `npm run check`: 394 backend + 31 frontend tests pass, coverage 97.4%. `npm run e2e`: 5 pass.

## 2026-12-18: 28 review findings (finance, chat, language, schemes, quotation, UI)

- Finance: PMEGP bank loan = project cost − own share (the subsidy is held by the bank for `pmegp.subsidy_lock_in_years` = 3 years, then adjusted); EMI/DSCR on the full loan; "effective loan after subsidy" shown for information only. Ramp-up 50%/75%/100% (`operations_defaults.ramp_up`) in the 12-month chart, the 5-year projection and the delay test. Delay test: interest-only during the moratorium, month by month. "Ready, with one risk" when the plan passes but the delay test does not. Break-even and "needed per day" (rounded up) are separate. Check-in month = working days per month from config. Stored files carry `engineVersion` and are re-evaluated on read.
- Chat: several facts per message + synonyms, one "Noted: …" line; no scheme question (engine recommends; optional "I already have a scheme in mind" in the form); progress counts the 9 required details; Start over resets the shared profile after an in-app confirm dialog (all `window.confirm` replaced); chat list scrolls itself only, taller on phones, typing indicator.
- Language: verdict and pages follow the selected language (`X-Taiyaar-Lang`); plain Hindi; her name as typed; ₹ everywhere incl. PDFs (Hind font); singular/plural unit nouns; jargon only in the bank's PDF.
- Schemes: answers use her ₹ figures and the lock-in; settings answers carry "Source: Taiyaar scheme settings (not yet checked against the official document)" and a matching footer.
- Quotation: samples generated from her plan (match / one item ~10% dearer / one item missing); entered values kept; plan vs quotation table; only real gaps flagged (no duplicate total warning; vendor warning names exactly what is missing); date picker; several quotations combined (missing only if missing from all; delete one). Photo reading on with Groq `qwen/qwen3.8-27b` (`LLM_VISION_MODEL`); rate-limit -> 503 `photo_busy` (samples fall back to their printed contents).
- UI: Menu button below 1024 px, wrapping row above; scroll padding so sticky bars never cover a focused field; 24 px+ consent box with clickable label; number boxes select their value on focus; "Well done!" once; Profile -> "Edit business details".
- Also fixed: the form no longer loses typed text when a second (StrictMode / slow) load arrives; EMI for a near-zero rate equals the zero-rate EMI (found by the property test).
- Sample data: Meena's household drawings 15,000 -> 12,000 so she stays the smaller-loan example; persona scripts lost their unused scheme answers.

## 2026-12-18: public link

- Production: esbuild bundle (`backend/dist/server.js`), Express serves the React build with a React Router catch-all, `PORT`/`HOST`, start refused without `MONGODB_URI` or a real `JWT_SECRET`, JSON 404 for unknown API paths. `render.yaml`, `npm run share`, docs/DEPLOY.md.
- Limits per IP and per account, and a daily ceiling on LLM and speech calls counted in MongoDB. 429 shows a message in her language. Demo note on the login page.
- Memory: the local embedding model peaked at 617 MB, so Render uses hash embeddings (418 MB). Scheme chunks are kept per embedding model.

## 2026-12-18: 13 retest findings (speed, chat, growth, check-ins, working capital)

- Speed: verdict and summary texts are written in the background, once per language and `profileVersion`, and stored in `ProjectFile.texts`; GET returns the stored text or a template at once (`services/texts.ts`). Every LLM call has `LLM_TIMEOUT_MS` (8 s, all attempts together). A long `retry-after` (daily limit) fails at once. Sample check-in weeks use templates. Frontend: TanStack Query (`lib/queries.ts`, `useLoad(url)`), skeletons.
- Cause of the slowness: the LLM ran inside the GET, and the Groq key was at its daily limit (100 requests a day for `openai/gpt-oss-120b`).
- Chat: facts taken from every message (category, education, woman entrepreneur, loans too); `pairs.ts` gives each amount to its item (aliases in `data/benchmarks/*.yaml`) with one read-back; progress counts all 22 questions; simple answers use rules, not the LLM; `describeWork.ts` writes the short work description.
- Working capital: months of raw material + months of fixed costs (`operations_defaults.working_capital_months`, `working_capital_by_business`), 1 + 1 by default; a note above `working_capital_review_share` (40%). Less money is set aside, so more plans fail the 3-month-delay test and show "ready, with one risk".
- Check-ins: weeks 1-4 are month 1, weeks 5-8 month 2; the weekly plan uses the ramp-up. The month estimate is for a normal month.
