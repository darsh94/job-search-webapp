# job-search-webapp

Hosted dashboard version of the discovery/ranking half of
[ai-job-search](../ai-job-search) — `/scrape` + `/rank`, reimplemented as a
Vercel Cron job + Postgres (Neon) + a Next.js dashboard, since the Claude Code
CLI workflow itself can't run inside a serverless function.

**Scope — discovery and ranking only.** This never drafts a CV/cover letter,
never compiles LaTeX, and never sends anything. Treat a "Strong Fit" entry
here the same way you'd treat a local `/rank` shortlist: a lead to review,
then apply manually (the local `ai-job-search` `/apply` flow stays the
better-reviewed path for that step — drafter/reviewer agents, posting
integrity gate, ATS text-layer verification — none of which this app
reimplements).

## What's here

- `app/api/cron/scrape-rank/route.ts` — the cron target. Queries
  freehire.me's public job API (same source `freehire-search` uses locally),
  scores each new posting against your profile via the Anthropic API, upserts
  into Postgres.
- `app/page.tsx` — dashboard reading the `jobs` table, ranked highest first.
- `lib/schema.sql` — the one table this needs.
- `lib/profile.ts` — your candidate profile, read from an env var (never
  committed).

## Setup

1. **Database.** In the Vercel dashboard, add a Postgres (Neon) database to
   this project — this sets `DATABASE_URL` automatically. Then run the schema
   once:
   ```bash
   psql "$DATABASE_URL" -f lib/schema.sql
   ```
2. **Anthropic API key.** Get one at console.anthropic.com (separate from
   your Claude Code subscription/billing) and set `ANTHROPIC_API_KEY` in the
   Vercel project's environment variables.
   - Optional: also set `OPENAI_API_KEY` (platform.openai.com) to enable an
     automatic fallback for scoring when Anthropic reports it's
     rate-limited, overloaded, or out of credit (`lib/scoring.ts`). Any other
     kind of Anthropic error (bad request, a bug on our side) is not
     silently masked by the fallback - it fails loudly instead. Leave this
     unset if you'd rather a real Anthropic outage just fail the run.
3. **Cron secret.** Generate one (`openssl rand -hex 32`) and set
   `CRON_SECRET` in the same place. Vercel Cron sends this automatically as
   `Authorization: Bearer <value>` once it's set — this is what stops anyone
   else from triggering the route.
4. **Your profile.** Set `PROFILE_JSON` — see `lib/profile.ts` for the shape
   and `.env.example` for a filled-in example. This is personal data: env var
   only, never commit it.
5. Copy `.env.example` to `.env.local` for local dev with the same values.

## Local dev

```bash
npm install
npm run dev
```

The dashboard at `/` will show a "could not reach the database" message until
`DATABASE_URL` is set and the schema's been applied — that's expected, not a
bug.

To trigger a scrape+rank run manually (instead of waiting for the cron
schedule in `vercel.json`):

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:3000/api/cron/scrape-rank
```

## Deploy

```bash
npx vercel
```

or connect the repo in the Vercel dashboard. The `crons` entry in
`vercel.json` (Monday and Wednesday, 16:00 UTC — 8am PST) only runs on
Vercel's hosting, not locally

> Vercel Cron schedules are UTC-only, with no timezone/DST awareness. 16:00
> UTC is 8am **standard** time (PST, UTC-8). Once Pacific time switches to
> PDT (UTC-7) in spring, this will fire at 9am local instead of 8am until the
> schedule is manually shifted to `0 15 * * 1,3` — there's no way to encode
> "always 8am Pacific" in a single cron expression.
or on a preview deployment's git branch other than production by default.

## Known limitations (read before trusting the shortlist)

- **Only one portal:** freehire.me. No LinkedIn equivalent here — LinkedIn's
  own terms are the reason the local CLI ships that one disabled by default,
  and scraping it from a shared serverless IP range is a worse idea than from
  your own machine.
- **No posting integrity gate.** The local workflow's `tools/posting_guard.py`
  (strips hidden text, invisible characters, injection-shaped lines) has no
  equivalent here yet — a posting's title/description go to the scoring
  model with only the trust-boundary instruction in the system prompt, not a
  deterministic pre-filter. Treat a result with an oddly-phrased description
  with extra suspicion.
- **No second-reviewer step.** `/apply` locally runs a drafter *and* a
  reviewer agent. This app's scoring is a single model call, same as local
  `/rank` (which is explicitly a triage score, not a final evaluation) — not
  a reason to skip `/apply`'s full evaluation before acting on a result here.
