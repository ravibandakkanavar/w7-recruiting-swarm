# Recruiting Swarm

Upload resumes against a job. Agents read them, score them, and draft an email to the good fits. A recruiter approves each email. The candidate picks their own interview slot.

```mermaid
flowchart LR
  R[Recruiter] -->|PDF| W[Next.js 16 on Vercel]
  W -->|file| S[(Supabase Storage)]
  W -->|rows + jobs| DB[(Postgres + pgvector)]
  subgraph Mac[Python worker, outbound only]
    P[Parser: GLiNER + rules] --> E[Scorer: bge + must-haves]
  end
  DB -->|poll| P
  S --> P
  E --> DB
  Mac -->|tick| W
  W --> L[Outreach: Groq or Claude]
  L -->|draft| H{Recruiter approves?}
  H -->|yes| B[Brevo email]
  B --> C[Candidate books a slot]
  C --> G[Google Calendar + Meet]
```

Agents are coordinated by a `stage` column and a Postgres queue. The order is fixed, so no LLM orchestrator is needed.

## Run it locally (no accounts needed)

```bash
cd services/worker && uv sync --python 3.12 && cd ../..
services/worker/.venv/bin/python scripts/local_db.py &        # Postgres + pgvector, no Docker
cp .env.example .env                                          # fill the three secrets with the commands shown
ln -s ../../.env apps/web/.env.local
set -a; . ./.env; set +a; services/worker/.venv/bin/python scripts/migrate.py
(cd services/worker && .venv/bin/uvicorn main:app --port 8000) &   # first run downloads the models
cd apps/web && npm ci && npm run build && npm start           # http://localhost:3000
```

External services are replaced by labelled stand-ins until you add keys: see [docs/SETUP.md](docs/SETUP.md). Emails land in `.local/outbox`.

## Tests

| What | Command |
|---|---|
| Web logic | `cd apps/web && npm test` |
| Real-Postgres flows: double sends, slot races, reminders, webhooks | `TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:54329/test npm run test:int` (create and migrate a `test` database first) |
| Browser, real models | `npx playwright test pipeline` with web and worker started with `SUPABASE_URL= GOOGLE_CLIENT_ID= LLM_PROVIDER=fake` |
| Browser, live Clerk, Supabase Storage and Groq | `CLERK_LIVE=1 npx playwright test clerk` with web started with `AUTH_MODE=`; it creates and deletes its own test user |
| Parser and scoring rules | `cd services/worker && .venv/bin/python -m pytest` |

## Results, and how far to trust them

All resumes are **synthetic**, written by the same author as the parser. They are cleaner and more regular than real ones. Treat these as regression numbers, not a forecast for real resumes.

**Parser**, mean field score (accuracy, or F1 for lists):

| | dev (12) | holdout (12) |
|---|---|---|
| GLiNER only* | 0.798 | 0.808 |
| Rules only | 0.549 | 0.550 |
| GLiNER + rules, first holdout run | 0.957 | **0.958** |
| GLiNER + rules, after fixing a PDF bullet bug found in dev | 0.999 | 1.000 |

*Date ranges still come from rules. 0.958 is the fairer figure: the fix came from a dev file, but holdout had been seen by then. The Claude-fallback comparison in the plan was not built.

**Scoring**, 4 JDs × 24 candidates: NDCG@5 1.00 blended vs 0.94 cosine only; Spearman 0.73 vs 0.75. Labels follow a written rule that uses must-have skills, which the blended score also uses, so its NDCG advantage is partly circular. Human labels are needed for a real claim.

**Outreach**, 10 synthetic candidates, Groq `openai/gpt-oss-120b`. The main failure was claiming a skill was used at a named employer when the resume only lists the skill:

| | Emails with an unsupported skill-at-employer claim (checked in code) |
|---|---|
| First prompt | 10 of 10 |
| Stricter prompt | 6 of 10 |
| Stricter prompt + code check with one retry | 1 of 10, and the recruiter is warned about it |

These inputs have no job descriptions under each role, which makes the claim easy to get wrong. The same set was used to tune and to measure. The LLM judge gave the final set 4.4 personalisation, 5.0 accuracy and 4.8 tone out of 5, but it also gave 5.0 accuracy to the version with 6 bad emails, so do not rely on it alone.

**Show-up rate**: "+40%" is the hypothesis this design targets, not a measured result. The app records attended/no-show and whether reminders were on, and `/metrics` compares them.

## Differences from plan.md

| Plan | Built | Why |
|---|---|---|
| Next.js 14 | 16 | 14 has been out of support since October 2025, and current Clerk does not support it |
| SendGrid | Brevo | SendGrid no longer has an ongoing free plan |
| Claude drafts | Groq by default, Claude with `LLM_PROVIDER=anthropic` | Free |
| Railway/Fly worker | Your Mac, polling | Free. Jobs wait while it is off |
| Automatic sending only | Also works with no email provider: copy the approved email and send it yourself | No email account needed |
| Replies by webhook | "Mark as replied" button | Inbound email needs a domain you own |

## Known limits

- Groq's free tier allowed 8,000 tokens a minute when tested. Larger batches are drafted more slowly; rate-limited jobs wait and do not fail.
- While the worker is off, drafts wait and reminders run only from Vercel's daily cron, so 1-hour reminders can be missed.
- Open tracking is approximate: mail clients block or preload pixels.
- Candidates cannot reschedule themselves; they reply to the email.
- The worker image and scanned-PDF OCR (needs `tesseract`) have not been exercised here.

## Privacy and fairness

- The text that is embedded leaves out name, contact details, location and university. Work history can still carry proxies, so scores should inform a person, not replace one. No bias audit has been done.
- The LLM sees first name, skills and work history only. Drafts are checked for invented numbers, links and length, and every send needs approval.
- Every query is scoped to the Clerk organization. Resumes sit in a private bucket behind 60-second links. Booking tokens are stored hashed and Google refresh tokens encrypted (AES-256-GCM).
- Deleting a candidate removes the file, profile, emails, interviews and history. Copies already in Brevo, the LLM provider and calendars follow those services' retention.
