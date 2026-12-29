# What is real and what is simulated

| Part | Status |
|---|---|
| Accounts | Real: phone or email + password (scrypt hash), JWT login, users stored in MongoDB (`MONGODB_URI`). Each user can only reach her own business (403 otherwise). "Delete my account" removes every record. |
| Finance engine (EMI, DSCR, stress tests, verdicts, smaller-loan search, growth projections, check-in status) | **Real code, tested.** The scheme parameters it uses are planning values, **not yet verified** (`verified: false` in `schemes.yaml`). |
| Registration (form and chat), Hindi number normaliser, read-backs | Real. Both write the same profile. |
| LLM texts (explanations, audio summary, scheme answers, rehearsal feedback, check-in notes, chat extraction) | **Real model, run live** through Groq (`openai/gpt-oss-120b`), in Hindi and English. Every text passes the number validator and the language check (pure Devanagari or pure English, no romanised Hindi, no other scripts, no internal codes), else it is regenerated, then replaced by a fixed template. On the Groq free tier (8,000 tokens/minute) bursts of requests can still fall back to templates. |
| Speech (Sarvam STT and TTS) | **Run live and working** in Hindi and English (round trip: spoken sentence → transcribed exactly). Microphone needs `localhost` or HTTPS. Can be switched off with `VOICE_ENABLED=false`. |
| Scheme Q&A | Real retrieval over the **official MUDRA FAQ page**. **PMEGP guidelines, PMEGP FAQ and FSSAI guidance are missing**, so PMEGP questions mostly get "not found". English answers quote the English source; Hindi answers quote the Hindi source where one exists. |
| Quotation check | The comparison is real code. **Photos are off**: no vision model is available on the configured endpoint, so she types the quotation lines (manual entry), and the UI says so. The 3 sample quotations (fictional vendors) are labelled. |
| Sample quotations | **Fictional vendors**, labelled "Sample". |
| Weekly check-ins | Her own weekly entries are real. **"Add sample weeks" is simulated** and labelled "For demonstration". |
| Helper dashboard / shared demo login | **Removed** in the redesign. |
| Benchmarks (prices, capacity, rent ranges) | Planning estimates, `verified: false`. |
| Accessibility | Lighthouse accessibility 100 on all 9 pages (automated, mobile emulation), **not tested with real or screen-reader users**. |

Nothing in Taiyaar has been validated with real founders, banks or DIC officers.
