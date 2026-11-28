# P4 — Recruiting Swarm: Build Plan

NER resume parser → pgvector candidate-JD scoring → Claude drafts personalised outreach → Google Calendar books slots.
Next.js 14 + Clerk recruiter dashboard, deployed to Vercel.

---

## 1. Architecture

The NER libraries (spaCy, GLiNER) are Python and use a lot of memory, so they won't run well in Vercel's Node serverless functions. The system is split into two services that share one Postgres database.

```
┌──────────────────────────────┐        ┌──────────────────────────────┐
│ Next.js 14 (Vercel)          │        │ Python worker (FastAPI)      │
│ - Clerk auth (recruiters)    │  HTTP  │ Railway / Fly.io / Modal     │
│ - Kanban dashboard           │ ─────► │ - PDF → text (pdfplumber)    │
│ - Email preview / approve    │        │ - GLiNER + spaCy NER         │
│ - Route handlers / Server    │        │ - Embeddings                 │
│   Actions: Claude, SendGrid, │        │ - Scoring job                │
│   Google Calendar            │        └──────────────┬───────────────┘
└──────────────┬───────────────┘                       │
               └──────────► Postgres + pgvector ◄──────┘
                            (Neon or Supabase)
               Storage: resumes in Supabase Storage / S3 / Vercel Blob
```

**The pipeline ("swarm") as agents:**
1. **Parser agent**: PDF → structured profile
2. **Scorer agent**: candidate vs JD fit score
3. **Outreach agent**: Claude drafts a personalised email
4. **Scheduler agent**: Google Calendar finds free slots, books one and sends the invite
5. **Human gate**: the recruiter approves or rejects between steps 3 and 4

The agents are coordinated as a simple state machine stored in the database: a `stage` column on each application, plus a job queue such as Inngest, Trigger.dev, or a Postgres table polled by the worker. An LLM orchestrator isn't needed. Steps run in a fixed order, so a state machine is cheaper and easier to debug.

---

## 2. Data model (Postgres + pgvector)

```sql
recruiters   (id, clerk_user_id, org_id, google_refresh_token_enc, timezone)
jobs         (id, org_id, title, description, must_have_skills text[],
              min_years_exp, embedding vector(1024), created_by)
candidates   (id, org_id, name, email, phone, location, skills text[],
              years_exp numeric, education jsonb, experience jsonb,
              resume_url, resume_text, embedding vector(1024))
applications (id, job_id, candidate_id, fit_score numeric, score_breakdown jsonb,
              stage enum('new','parsed','scored','draft_ready','approved',
                         'contacted','scheduled','interviewed','rejected'),
              updated_at)
outreach     (id, application_id, subject, body, status enum('draft','approved','sent','replied'),
              sendgrid_msg_id, sent_at, opened_at)
interviews   (id, application_id, gcal_event_id, start_at, end_at,
              booking_token, status enum('proposed','booked','attended','no_show'))
events_log   (id, application_id, actor, type, payload jsonb, created_at)  -- audit trail
```

Add an HNSW index on `candidates.embedding` and `jobs.embedding` using `vector_cosine_ops`.

---

## 3. Component plans

### A. Resume parser (Python)
- **Text extraction**: `pdfplumber` or `pymupdf`. Fall back to OCR (`pytesseract`) when the PDF has no text layer.
- **NER**: use GLiNER (`urchade/gliner_medium-v2.1`) with zero-shot labels: `person`, `email`, `phone`, `skill`, `job title`, `company`, `degree`, `university`, `date`. Use spaCy for sentence and section splitting and for date parsing.
- **Post-processing**:
  - Use regex for email and phone, since it beats NER on those.
  - Normalise skills against a skill dictionary (e.g. "JS" → "JavaScript").
  - Compute years of experience from the date ranges in the experience section.
- **Output**: a Pydantic `CandidateProfile`.
- **Optional fallback**: if confidence is low, send the text to Claude with a JSON schema. It's a good comparison point for the write-up.

### B. Scoring
- **Embeddings**: either `bge-large-en-v1.5` (local, free, 1024 dimensions) in the worker or a hosted API such as Voyage. Embed:
  - the candidate as a summary of skills, titles and experience, not the raw resume
  - the JD as its responsibilities and requirements
- **Fit score**: a blend, so the number can be explained:
  - `0.6 × cosine_similarity`
  - `+ 0.3 × must-have skill coverage`
  - `+ 0.1 × experience match`
- Store `score_breakdown` so the dashboard can show why a candidate scored what they did.
- Use pgvector to rank the top N candidates for a JD:
  ```sql
  SELECT ... ORDER BY embedding <=> $jd_embedding LIMIT 50
  ```

### C. Outreach (Claude)
- **Model**: `claude-sonnet-5-5` for drafting, or `claude-haiku-5-5` for high volume at lower cost.
- **Prompt input**: the candidate profile, JD highlights, recruiter name and company tone.
- **Output**: structured `{subject, body, personalisation_points[]}`.
- **Guardrails**:
  - No made-up claims: only mention facts present in the profile.
  - Keep the email under about 150 words.
  - Include a booking link.
- Every draft lands in `outreach` as `draft`. Nothing is sent until a recruiter approves it.
- **Sending**: SendGrid sends approved emails. The event webhook tracks `opened` and `replied` and updates the record.

### D. Calendar scheduling
- **Google OAuth per recruiter**: use the `calendar.events` and `calendar.freebusy` scopes, and store the refresh token encrypted. Clerk's Google OAuth can provide the token, but a separate consent flow is simpler for offline access.
- **Booking flow**, which drives show-up rate:
  1. The email contains a tokenised link: `/book/[token]`.
  2. That public page calls `freebusy.query` on the recruiter's calendar and shows 3–5 open slots in the candidate's timezone.
  3. The candidate picks a slot. The app calls `events.insert` with the candidate as an attendee, a Google Meet link (`conferenceData`) and `sendUpdates=all`.
  4. The app updates `interviews` and moves the application to `scheduled`.
- **Reminders**: email at 24 hours and 1 hour before, sent via SendGrid scheduled sends or a cron job. Reminders are the main way to reach the "+40% show-up" impact.

### E. Recruiter dashboard (Next.js 14 App Router + Clerk)
- **Auth**: Clerk Organizations for multi-tenancy. Every query is filtered by `org_id` through middleware.
- **Pages**:
  - `/jobs`: create or edit a JD. Saving it triggers embedding.
  - `/jobs/[id]/pipeline`: kanban with one column per `stage`, using `dnd-kit` for drag and drop. Each card shows the fit score badge, top skills and the next action.
  - `/candidates/upload`: bulk PDF upload that goes to storage and enqueues a parse job.
  - `/candidates/[id]`: parsed profile with an editable view to correct NER mistakes, the score breakdown and a timeline built from `events_log`.
  - `/outreach/[id]`: email preview and editor with Approve & Send, Regenerate and Reject buttons.
  - `/settings`: connect Google Calendar, set working hours and interview length.
  - `/book/[token]`: a public page for candidates, with no Clerk login.
- **Live updates**: polling, Supabase Realtime, or Server-Sent Events, so cards move as the agents finish.
- **UI**: shadcn/ui + Tailwind.

---

## 4. Repo layout

```
recruiting-swarm/
├── apps/web/            # Next.js 14 + Clerk (Vercel)
│   ├── app/(dashboard)/...  app/book/[token]/...  app/api/...
│   └── lib/{db.ts, claude.ts, sendgrid.ts, gcal.ts}
├── services/worker/     # FastAPI + GLiNER/spaCy + embeddings (Docker)
│   ├── parser/  scoring/  jobs/  tests/
├── db/migrations/       # SQL with Drizzle or Prisma (pgvector enabled)
├── fixtures/resumes/    # 20–30 sample PDFs + labelled ground truth
└── docker-compose.yml   # local Postgres+pgvector, worker
```

---

## 5. Build phases (about 1 week)

| Day | Phase | Done when |
|---|---|---|
| 1 | **Foundation**: monorepo, Postgres+pgvector, Drizzle schema, Clerk with orgs, Vercel deploy of an empty shell | A logged-in recruiter sees an empty dashboard in production |
| 2 | **Parser**: FastAPI worker, PDF extraction, GLiNER + regex, upload endpoint, job queue | Uploading a PDF produces a `candidates` row; at least 85% field accuracy on the fixtures |
| 3 | **Scoring**: embeddings for JD and candidates, blended score, ranked list | The JD page shows ranked candidates with a score breakdown |
| 4 | **Outreach**: Claude draft generation, preview/edit/approve UI, SendGrid send + webhook | An approved email arrives in an inbox and opens are tracked |
| 5 | **Calendar**: Google OAuth, freebusy, `/book/[token]`, event insert with Meet, reminders | The candidate books a slot, both calendars show the invite and the stage becomes `scheduled` |
| 6 | **Kanban + polish**: drag-and-drop stages, timeline, live updates, error states | The full pipeline can be demoed end to end |
| 7 | **Eval + ship**: metrics, README, architecture diagram, demo video | Portfolio-ready |

---

## 6. Evaluation & metrics (portfolio evidence)
- **Parser**: precision and recall per field against a hand-labelled set of 20–30 resumes. Compare GLiNER alone, GLiNER + regex, and Claude as the fallback.
- **Scoring**: label about 10 candidates per JD as good, ok or bad, then report NDCG@5 or Spearman correlation with the fit score.
- **Outreach**: a Claude-as-judge rubric covering personalisation, accuracy (no made-up facts) and tone, plus a manual spot check.
- **Show-up rate**: the "+40%" is a business claim. Instrument for it with an `attended`/`no_show` field and reminders on vs. off, and present it as the hypothesis the design targets unless real data is collected.

---

## 7. Risks & mitigations

| Risk | Mitigation |
|---|---|
| GLiNER and torch are too big for serverless | Run them in a separate Docker worker (Railway, Fly, or Modal with GPU optional) |
| Google OAuth verification is needed for sensitive scopes | Use test-user mode during development and add demo accounts as test users |
| Emails go to spam | Set up SendGrid domain authentication (SPF and DKIM) on the sending domain |
| Resumes are PII | Use encrypted storage, signed URLs, org-scoped queries and a delete-candidate path for GDPR |
| Bias in scoring | Leave name, gender and age out of the embedding text, and say so in the README |
| Claude drafts made-up facts | Use structured output, a grounded prompt and approval before every send |

---

## 8. Environment variables

`DATABASE_URL`, `CLERK_*`, `ANTHROPIC_API_KEY`, `SENDGRID_API_KEY`, `SENDGRID_WEBHOOK_SECRET`, `GOOGLE_CLIENT_ID/SECRET`, `TOKEN_ENCRYPTION_KEY`, `WORKER_URL`, `WORKER_SHARED_SECRET`, `BLOB_*`

---

## 9. Open decisions (settle before Day 1)

- **Embeddings**: a local `bge` model in the worker (free) or a hosted API (simpler and lighter). Recommended: local `bge`, since the worker already loads ML models.
- **Database and storage**: Neon plus Vercel Blob, or Supabase for both. Recommended: Supabase.
