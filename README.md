# job-search-webapp

Hosted dashboard version of the discovery/ranking half of
[ai-job-search](../ai-job-search) — `/scrape` + `/rank`, reimplemented as a
Vercel Cron job + Postgres (Neon) + a Next.js dashboard, since the Claude Code
CLI workflow itself can't run inside a serverless function.

**Scope — discovery, ranking, and resume drafting. Never sends anything.**
This app never submits an application. A "Tailor resume" click produces a
*draft* PDF for you to review and send yourself; treat a "Strong Fit" entry
and its draft resume the same way you'd treat a local `/rank` shortlist and
an unreviewed `/apply` draft — the local `ai-job-search` `/apply` flow stays
the better-reviewed path (drafter/reviewer agents, posting integrity gate,
ATS text-layer verification — none of which this app reimplements).

## What's here

- `app/api/cron/scrape-rank/route.ts` — the cron target. Queries two
  sources — freehire.me's public job API (same one `freehire-search` uses
  locally) and nextplay.so's opportunities API (see `lib/nextplay.ts`) —
  scores each new posting against your profile via the Anthropic API, upserts
  into Postgres.
- `app/api/jobs/[id]/tailor/route.ts` — generates a tailored resume PDF
  on demand for one job (see "Resume tailoring" below).
- `app/page.tsx` — dashboard reading the `jobs` table, ranked highest first,
  with an Apply link and a "Tailor resume" button per job.
- `lib/schema.sql` — the two tables/columns this needs.
- `lib/profile.ts` — your candidate profile (for scoring), read from an env
  var (never committed).
- `lib/resume-data.ts` — your actual resume content (for tailoring), same
  env-var pattern.
- `lib/tailor.ts` — the tailoring call and its fabrication guards (see below).
- `lib/resume-pdf.tsx` — renders a `TailoredResume` to PDF via
  `@react-pdf/renderer` (pure JS, no LaTeX/headless-browser dependency, so it
  actually runs in a Vercel serverless function).

## Resume tailoring

Clicking "Tailor resume (draft)" on a job calls `/api/jobs/<id>/tailor`,
which returns a PDF directly (opens in a new tab). It is designed so the
model cannot fabricate anything:

- **Bullets are never reworded.** The model only selects and reorders which
  of your real, verbatim bullets to show per role — it cannot change their
  wording, numbers, or claims.
- **Skill categories are only reordered**, never invented or edited.
- **The summary is the one freely-written field** — and it's checked after
  the fact: every number appearing in the generated summary must already
  appear somewhere in your real resume, or the tailored summary is discarded
  and your original summary is used verbatim instead (`summaryFallbackUsed`
  in the response data signals when this happened).
- Any experience entry or bullet index the model names that doesn't match
  your real resume is silently dropped rather than trusted.

This is still a **draft for your review**, not a reviewed, ATS-verified,
ready-to-send document the way local `/apply`'s output is.

## Hard requirements: US location and H1B sponsorship

Every scored posting is also checked against two hard requirements, same
PASS/FAIL/FLAG convention as ai-job-search's local `/rank` location/language
gates:

- **US location** is filtered at the source — the freehire search itself
  only requests `countries=us` postings, so this is a real filter, not a
  post-hoc guess from posting text. A `FAIL` from the model (e.g. a posting
  that's ambiguously tagged but clearly requires relocating outside the US)
  still excludes it as a backstop; `FLAG` (unclear) keeps it ranked with a
  visible ⚠ marker.
- **H1B/visa sponsorship** has no structured field anywhere in freehire's
  API — it's inferred by the scoring model from the posting text alone.
  `FAIL` (posting explicitly states no sponsorship) excludes the job;
  `FLAG` (sponsorship isn't mentioned either way — the common case, since
  most postings don't address it) keeps the job ranked with a visible ⚠
  marker so you judge it per-posting, same as location ambiguity. A
  stricter FAIL-or-FLAG-excludes policy was tried and reverted after a live
  test excluded 10/10 real postings — see the cron route's comment for
  details if you want to re-tighten this later.

Excluded jobs are still recorded (`status: 'excluded'`, with
`exclusion_reason`) so they're never re-scored on a later run, but they
never appear on the dashboard, which only shows `status: 'ranked'`.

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
5. **Your resume.** Set `RESUME_JSON` — see `lib/resume-data.ts` for the shape
   and `.env.example` for a filled-in example. Also personal data: env var
   only. Only needed if you want the "Tailor resume" button to work; the rest
   of the app functions without it.
6. Copy `.env.example` to `.env.local` for local dev with the same values.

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
Vercel's hosting, not locally or on a preview deployment's git branch other
than production by default.

> Vercel Cron schedules are UTC-only, with no timezone/DST awareness. 16:00
> UTC is 8am **standard** time (PST, UTC-8). Once Pacific time switches to
> PDT (UTC-7) in spring, this will fire at 9am local instead of 8am until the
> schedule is manually shifted to `0 15 * * 1,3` — there's no way to encode
> "always 8am Pacific" in a single cron expression.

## Known limitations (read before trusting the shortlist)

- **Two portals, both best-effort.** freehire.me has a documented-enough
  public API. nextplay.so does not — `lib/nextplay.ts`'s endpoint and query
  params were reverse-engineered from the site's own JS bundles
  (2026-12-04), not from published docs. It's the same kind of "a public API
  the site's own frontend calls unauthenticated" as freehire, but with no
  stability guarantee: nextplay can change its internal API shape at any
  time with no notice, which would show up as every `nextplay` search
  silently returning errors in the cron response's `errors` array. No
  LinkedIn equivalent here either — LinkedIn's own terms are the reason the
  local CLI ships that one disabled by default, and scraping it from a
  shared serverless IP range is a worse idea than from your own machine.
- **No posting integrity gate.** The local workflow's `tools/posting_guard.py`
  (strips hidden text, invisible characters, injection-shaped lines) has no
  equivalent here yet — a posting's title/description go to the scoring
  model with only the trust-boundary instruction in the system prompt, not a
  deterministic pre-filter. Treat a result with an oddly-phrased description
  with extra suspicion.
- **No second-reviewer step.** `/apply` locally runs a drafter *and* a
  reviewer agent. This app's scoring and tailoring are each a single model
  call (with fabrication guards on tailoring - see above - but no
  independent reviewer checking the result).
- **No authentication on any route.** The dashboard and the tailor endpoint
  are both unauthenticated - anyone with your deployment's URL can view your
  shortlist and generate a resume PDF with your real contact details. Fine
  for a quick personal project behind an obscure URL; add real auth (e.g.
  Vercel's own password protection on the project, or a proper auth
  provider) before sharing the link with anyone or relying on it staying
  private.
- **No ATS text-layer verification.** The local workflow's `verify_pdf.py`
  confirms a compiled PDF's embedded text layer is what an ATS parser would
  actually read. This app's PDF output hasn't been checked that way.
