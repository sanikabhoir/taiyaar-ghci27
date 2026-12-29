# Scheme documents

Taiyaar answers scheme questions **only** from text retrieved from these files, and shows the
document name, section and page with every answer. If nothing relevant is found it says:
"Is sawaal ka jawab guideline mein nahi mila; DIC office se poochhein."

## What is here

| File | Status |
|---|---|
| `mudra_faq.html` | Present. Official page downloaded from https://www.mudra.org.in/faq on 2026-12-17. |

## Files the team must add (could not be downloaded from the build machine)

The KVIC portal (`kviconline.gov.in`) did not resolve from the build machine, and the FSSAI guidance
PDF links we tried returned 404. **We did not invent any text in their place.** Please download these
from the official sites and save them here with exactly these names:

| Save as | What | Where to get it |
|---|---|---|
| `pmegp_guidelines.pdf` | PMEGP scheme guidelines (latest revision, with margin money table, negative list, EDP section) | KVIC PMEGP portal: https://www.kviconline.gov.in/pmegp/ (Guidelines) |
| `pmegp_faq.pdf` | PMEGP FAQ | KVIC PMEGP portal (FAQ) |
| `fssai_registration_guidance.pdf` | FSSAI basic registration / licence guidance for small food businesses | https://foscos.fssai.gov.in/ (Guidance documents) |

Then run `npm run seed`. Ingestion picks up any file listed in `sources.yaml`; files that are
listed but missing are reported and skipped. To add another document, add an entry to `sources.yaml`.

After adding the PMEGP PDF, also check every value in `backend/src/config/schemes.yaml` against it and
set `verified: true` only for values a team member has checked.
