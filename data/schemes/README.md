# Scheme documents

Taiyaar answers scheme questions **only** from these files and from the rules in `backend/src/config/schemes.yaml`,
and shows the document name and page. If nothing fits, it tells her to ask the DIC office.

## What is here

| File | Source |
|---|---|
| `mudra_faq.html` | Official page https://www.mudra.org.in/faq, downloaded on 2026-12-17 |
| `pmegp_guidelines.txt` | Text of the official [PMEGP guidelines, 7 December 2023](https://pmegp.msme.gov.in/Documents/UserManual/Revisedguidelines07.12.2023.pdf), with page numbers. The subsidy table is a picture in the PDF, so it was typed from the page |

## Still missing

We could not download official copies of these, and **did not invent any text in their place**:

| Save as | What | Where to look |
|---|---|---|
| `pmegp_faq.pdf` | PMEGP FAQ | The PMEGP portal |
| `fssai_registration_guidance.pdf` | FSSAI registration for small food businesses | https://foscos.fssai.gov.in/ |

Save a file under its name here and run `npm run seed`. To add another document, add it to `sources.yaml`.

The team verified the PMEGP and Mudra rules in `schemes.yaml` against these two documents on 30 December 2026; each rule names its page or question. If you change a value, set it to `verified: false` until it has been checked again. The missing documents above are **not yet verified**.
