# Improvement log

Problems found by auditing Taiyaar as a first-time founder (Hindi, cheap phone, slow network), as a judge with three
minutes, and as a senior engineer. Sorted by severity. Status: `open`, `fixed`, or `won't fix` with the reason.

## Cycle 1

### Critical

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 1 | Login | No way to see the product without signing up and filling a long form | A judge with three minutes may never reach the dashboard | fixed |
| 2 | Schemes, to-do, PDFs | The official PMEGP portal says new applications are presently unavailable (seen 30 Dec 2026), but the app tells her to apply | She could waste weeks on an application that cannot be submitted | fixed |
| 3 | App start (`session.tsx`) | If `/api/me` fails once (cold start, weak network) the grey loading screen stays forever | The app looks dead, with no way to retry | fixed |

### Major

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 4 | Scheme questions | The official PMEGP guideline is not in the app, and a newly added document would never be loaded into an existing database | Questions about the recommended scheme cannot quote the official text | fixed |
| 5 | PMEGP training | Training is shown as always compulsory; the guideline makes it optional for projects up to ₹2 lakh | Wrong advice for exactly the small businesses this is for | fixed |
| 6 | PMEGP eligibility | The class 8 rule for larger projects is not checked | She could be told "ready" and then be refused | fixed |
| 7 | PMEGP working capital | The 40% / 60% limit is only a vague hint | The bank may cut the project cost; she should know the amount | fixed |
| 8 | `finance.ts` | A Mudra loan between two categories (for example ₹50,000.40) matches none and is refused as too large | A valid plan is rejected because of paise | fixed |
| 9 | `server.ts` | The port opens only after the database, documents and model list are ready | Slow cold start; the host can mark the deploy as failed | fixed |
| 10 | Login | Nothing explains the wait while the free server wakes up | It looks broken on the first visit | fixed |
| 11 | Uploads | A photo that is too large gives a server error; only the declared file type is checked | Confusing failure, and unsafe input is accepted | fixed |
| 12 | Delete my data | Cached speech audio can contain her name and figures, and is not deleted | Breaks the privacy promise | fixed |

### Minor

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 13 | Sign-up | Password hashing blocks the server; two sign-ups at once give a server error | Slow or confusing when busy | fixed |
| 14 | API | No security headers | Basic hardening is expected | fixed |
| 15 | Practice, Growth, Know your business | Some buttons fail silently | She does not know whether it worked | fixed |
| 16 | Voice | Old audio keeps playing after a language change; the microphone can stay on after leaving the page | Confusing, and a privacy worry | fixed |
| 17 | Quotation photo | Photos are sent at full size; the same file cannot be chosen twice | Fails on slow mobile data | fixed |
| 18 | Schemes | Mudra shows "subsidy kept by the bank for 0 years: ₹0" | Meaningless line | fixed |
| 19 | Schemes (Hindi) | The subsidy note says the subsidy is added to the loan | The opposite of what happens | fixed |
| 20 | Checklist | The rural area certificate is missing; Udyam registration is shown before applying | Missing paper, wrong order | fixed |
| 21 | PMEGP negative list | Only English words are recognised | A Hindi description is not checked | fixed |
| 22 | README and docs | No screenshots or "why"; some pages describe old behaviour | First thing a judge reads | fixed |

## Cycle 2

### Critical

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 23 | Both PDFs | Long table rows were printed on top of each other | The paper she hands to the bank could not be read | fixed |
| 24 | Chat | "No rent" or "woman, OBC, no loan" could be saved as "not a woman" | Her subsidy would be cut by mistake | fixed |
| 25 | Scheme answers, verdict | The AI rephrased checked rules and money sentences and sometimes changed their meaning | Wrong advice about a loan. Checked rules and money sentences are now shown exactly as the code writes them | fixed |

### Major

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 26 | Handover brief | Said "Ready" while the dashboard said "Ready, with one risk" | Two different answers on the same file | fixed |
| 27 | AI | The free AI plan allows 10 requests a minute and 100 a day per model; after that, features waited and then failed | A judge could see it stall. Backup models take over, and every feature has an answer without AI | fixed (the limit itself stays) |
| 28 | Chat | A long sentence filled one field, and the rest was asked again | Slow and annoying by voice | fixed |
| 29 | Verdict | A plan with no equipment, no costs and no sales was "Ready" for a loan of ₹0; PMEGP also accepted a plan with nothing to buy, which its guideline refuses | Nonsense result, wrong eligibility | fixed |
| 30 | Verdict | A plan that loses money said "you keep ₹-2,000 … you can pay it" | The opposite of the truth, on the most important screen | fixed |
| 31 | Practice | Feedback showed internal codes and praised impossible claims | Poor coaching. The rating and tip now come from rules | fixed |
| 32 | Scheme questions | Questions about pledging gold, land, waiting time or rejection got "not found" or a poor quote | These are the first things a founder asks | fixed |
| 33 | Whole app | If a page crashed, the screen went white | It looks dead, with no way back | fixed |

### Minor

| # | Where | Problem | Why it matters | Status |
|---|---|---|---|---|
| 34 | Dashboard | "Ready, with one risk: a loan of …" read as if the loan was the risk; the risk was a long block of text | Hard to understand at first reading | fixed |
| 35 | Verdict reasons | Used "DSCR" and "EMI" | Bank words she should not need; they stay in the bank's PDF tables | fixed |
| 36 | First load | Blank screen until the script arrives | On 3G it looks broken | fixed |
| 37 | Document checklist | Ticks were lost on reload, and the boxes shrank next to long text | She loses her place | fixed |
| 38 | Quotation table | Cut off on a 360 px phone | Prices hidden | fixed |
| 41 | Project report | "Buffer runs short in 4 months" next to "month 2" on the dashboard | The two numbers looked like a contradiction | fixed |

### Polish

| # | Where | Problem | Status |
|---|---|---|---|
| 39 | Hindi and English texts | Singular and plural, unit words, date format | fixed |
| 40 | Top bar, Know your business | Small tap targets; the two columns of figures touched on a wide screen | fixed |

## Cycle 3 (on the live site, with the real AI)

| # | Severity | Where | Problem | Why it matters | Status |
|---|---|---|---|---|---|
| 42 | Major | Weekly check-in | The AI turned "if sales grow as planned, you keep …" into "you will keep …" | An estimate became a promise. The note is now written by code | fixed |
| 43 | Minor | Practice | A clear answer was told "the amount is not clear", then "Right" | Confusing. The AI now comments only on answers that need work | fixed |

## Checked and left as it is

| What | Why |
|---|---|
| Two practice answers sent at the same moment | Both answer the same question and the last one is kept. Queuing them would make a double tap answer the next question |
| One JavaScript file (134 kB compressed) | Splitting it by page saves only 16 kB on first load, and a page that fails to load on a weak network would be worse |
| Planning assumptions (interest rate, loan period, verdict limits) | No official document sets them. The PMEGP and Mudra rules were verified by the team on 30 December 2026 |
| PMEGP FAQ and FSSAI guidance | Not in the app: no official copy could be downloaded |
| Real founders, banks and screen-reader users | Not tested with any of them yet |
