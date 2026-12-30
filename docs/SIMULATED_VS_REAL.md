# What is real and what is simulated

| Part | Status |
|---|---|
| Accounts | Real: phone or email + password (scrypt hash), JWT login, users stored in MongoDB. Each user can only reach their own business (403 otherwise). "Delete everything" removes every record. |
| Finance engine (EMI, DSCR, stress tests, verdicts, smaller-loan search, growth projections, check-in status) | **Real code, tested.** PMEGP and Mudra rules were **verified by the team** against the official documents on 30 December 2026 (pages in `schemes.yaml`). Interest rate, loan period, verdict limits and Mudra's 10% own share are **planning assumptions**: no official document sets them. |
| Registration (form and chat), Hindi number normaliser, read-backs | Real. Both write the same profile. |
| AI (reading long chat answers, choosing the scheme rule or passage for a question, a one-line comment on practice answers that need work, quotation photos) | **Real models, run live** through Groq. Verdict, summary and check-in sentences are written by code; `AI_REWRITES=true` lets the AI rephrase them. AI text passes a number check and a language check, else a fixed text is used. The Groq free plan allows about 10 requests a minute and 100 a day per model; backup models take over, and after that the app continues without AI. |
| Speech (Sarvam STT and TTS) | **Run live and working** in Hindi and English (round trip: spoken sentence → transcribed exactly). Microphone needs `localhost` or HTTPS. Can be switched off with `VOICE_ENABLED=false`. |
| Scheme questions | Checked rules and quotes from the **official PMEGP guidelines (7 December 2023)** and the **official MUDRA FAQ**, with the page shown. The **PMEGP FAQ and FSSAI guidance are missing**, so some questions get "ask the DIC office". |
| Quotation check | The comparison is real code. A photo is read by a real vision model and she confirms the amounts; she can also type them. |
| Sample quotations | **Fictional vendors**, labelled "Sample". |
| Weekly check-ins | Her own weekly entries are real. **"Add sample weeks" is simulated** and labelled "For demonstration". |
| "Try the demo" | Opens a private copy of a **fictional founder** (Sunita) with sample check-ins, labelled "Sample". The copy is deleted after a day. |
| Benchmarks (prices, capacity, rent ranges) | Planning estimates, `verified: false`. |
| Accessibility | Lighthouse accessibility 100 on all 9 pages (automated, mobile emulation), **not tested with real or screen-reader users**. |

Nothing in Taiyaar has been validated with real founders, banks or DIC officers.
