# Going live

Everything here has a free plan. Put values in `.env` (gitignored), never in chat or commits.
Do the steps in order. After each one, restart the web app and the worker: the yellow "Local demo" banner lists what is still a stand-in.

## 1. Supabase (database and resume storage)
1. Create a project at supabase.com. Free projects pause after about a week of inactivity; resume them from the dashboard.
2. Connect → **Transaction pooler** → copy the URI into `DATABASE_URL`.
3. Project Settings → API: copy the URL into `SUPABASE_URL` and the service role (secret) key into `SUPABASE_SERVICE_ROLE_KEY`.
4. Storage → New bucket → name `resumes`, **Public off**.
5. Create the tables: `set -a; . ./.env; set +a; services/worker/.venv/bin/python scripts/migrate.py`
Check: upload a resume; it appears in the bucket and on the board.

## 2. Groq (email drafts)
console.groq.com → API Keys → `GROQ_API_KEY`. Read Groq's current data policy before using real candidates' data.
To use Claude instead: `LLM_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` (pay as you go).
Check: press Regenerate on a draft. Then run the outreach evaluation (command at the top of `apps/web/evals.mts`).

## 3. Clerk (sign-in)
1. Create an application at dashboard.clerk.com. Enable **Organizations**, membership required.
2. Copy `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` and `CLERK_SECRET_KEY`. Delete the `AUTH_MODE=dev` line.
Check: `/jobs` asks you to sign in and choose an organization. Demo data belongs to `dev_org`, so you start empty.

## 4. Google Calendar
1. console.cloud.google.com → new project → enable **Google Calendar API**.
2. OAuth consent screen → External → add your Gmail address as a **test user**. In testing mode Google expires refresh tokens after about 7 days, so expect to reconnect.
3. Credentials → OAuth client → Web application. Redirect URIs: `http://localhost:3000/api/google/callback` and later `https://<your-app>/api/google/callback`.
4. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`, then Settings → Connect Google Calendar.
Check: book a slot with a second email address; both calendars show the event with a Meet link.

## 5. Brevo (email, optional)
Without it the app uses no-email mode: approving shows the finished email with its private booking link for you to copy and send yourself. App reminders are off, and Google Calendar still sends its own invite. To try this mode locally set `EMAIL_MODE=manual`.

1. brevo.com → SMTP & API → API key → `BREVO_API_KEY`.
2. Senders → verify one address you own → `BREVO_SENDER_EMAIL`. A domain with SPF and DKIM gives much better delivery than a Gmail address.
3. Once deployed: Transactional → Settings → Webhook → `https://<your-app>/api/webhooks/brevo`, authentication **token** = `BREVO_WEBHOOK_SECRET`, events: delivered, opened, unique opened, bounces, spam, blocked.
Check: send to yourself, open it, and see Delivery update.

## 6. Vercel
1. Import the repo. Settings → Build and Deployment → Root Directory: `apps/web` (with the default, every page is a 404).
2. Add every variable that has a value in `.env` **except** `ALLOW_FAKES` and `AUTH_MODE`. `DATABASE_URL` must be the Supabase one, not 127.0.0.1. Set `APP_URL` to the deployed URL.
3. On your Mac set `WEB_URL` to the deployed URL and keep the worker running.
Check: the app refuses to run any stand-in on Vercel, so a missing key shows as an error rather than fake data.
