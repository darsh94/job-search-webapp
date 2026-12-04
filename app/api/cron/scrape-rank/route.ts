import { NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { getProfile } from "@/lib/profile"
import { searchFreehire, jobKey } from "@/lib/freehire"
import { searchNextplay, fetchNextplayDescription } from "@/lib/nextplay"
import { scoreFit } from "@/lib/scoring"
import { bandFor } from "@/lib/scoring-common"
import { isPreferredLocation, LOCATION_SCORE_BONUS } from "@/lib/location-preference"

export const maxDuration = 300 // seconds; harmless to request even on plans that cap lower

// A scoring call is a network round-trip to Anthropic (or OpenAI on
// fallback) - sequentially scoring everything a broad search returns across
// several target titles blew past even a generous maxDuration (#3: a 4-title
// profile timed out at 60s with ~40 candidate jobs). Capped here the same
// way the local /rank --limit defers rather than drops: anything beyond the
// cap just isn't recorded yet, so it's picked up fresh on the next scheduled
// run (dedup only skips jobs already in the table). The cap counts every
// scoring call made this run across every portal, including ones that end up
// excluded by a veto - an excluded job still cost a call.
const MAX_PROCESSED_PER_RUN = 10
const FETCH_LIMIT_PER_TITLE = 10

interface Candidate {
  id: string
  portal: string
  title: string
  company: string | null
  location: string | null
  url: string
  posted_at: string | null
  description?: string
}

/** Each portal's search, normalized to one shape so the rest of the run doesn't care which portal a job came from. */
async function fetchCandidates(title: string): Promise<{ portal: string; candidates: Candidate[] }[]> {
  const results: { portal: string; candidates: Candidate[] }[] = []

  // US-only at the source: freehire tags each posting's countries facet, so
  // this is a real filter, not just a hint - cheaper than scoring a job only
  // to veto it on location afterward.
  const { jobs: freehireJobs } = await searchFreehire(title, FETCH_LIMIT_PER_TITLE, { countries: ["us"] })
  results.push({
    portal: "freehire",
    candidates: freehireJobs.map((j) => ({ portal: "freehire", ...j })),
  })

  // nextplay has no equivalent source-level country filter (see
  // lib/nextplay.ts) - US/location is left entirely to the model's
  // locationVerdict veto below, same backstop that already exists for
  // freehire's edge cases.
  //
  // Description is deliberately NOT fetched here: nextplay's list endpoint
  // omits it, and fetching every candidate's detail page eagerly - before
  // the per-run processed cap even applies - would burn up to
  // FETCH_LIMIT_PER_TITLE extra round-trips per title even for jobs that
  // never get scored. Fetched lazily instead, in the main loop, only for a
  // job that actually reaches scoring.
  const { jobs: nextplayJobs } = await searchNextplay(title, FETCH_LIMIT_PER_TITLE)
  results.push({ portal: "nextplay", candidates: nextplayJobs.map((j) => ({ portal: "nextplay", ...j })) })

  return results
}

/**
 * Discovery + ranking only - the Vercel-hosted equivalent of ai-job-search's
 * /scrape + /rank, never drafts or sends anything. Triggered by Vercel Cron
 * (see vercel.json) or manually with the CRON_SECRET bearer token.
 *
 * Sources: freehire.me and nextplay.so (both unauthenticated public APIs the
 * sites' own frontends call - see each lib/*.ts file for how they were
 * found/verified live before being wired in).
 *
 * Hard requirements: US location and H1B/visa sponsorship. Both use the same
 * FAIL-excludes/FLAG-stays-ranked-with-a-marker convention as ai-job-search's
 * local /rank location/language gates. A stricter FAIL-or-FLAG-excludes
 * sponsorship policy was tried and reverted (2026-12-02): live-tested against
 * 10 real postings, it excluded all 10, since most postings simply don't
 * mention sponsorship at all (FLAG) rather than explicitly offering it
 * (PASS) - that volume tradeoff wasn't what was wanted, so FLAG goes back to
 * ranking-with-a-visible-marker so sponsorship gets judged per-posting
 * instead of assumed absent.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization")
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const profile = getProfile()
  const scored: { id: string; title: string; company: string | null; portal: string; score: number; verdict: string }[] = []
  const excluded: { id: string; title: string; company: string | null; portal: string; reason: string }[] = []
  const errors: { query: string; error: string }[] = []
  let processed = 0
  let deferred = false

  outer: for (const title of profile.targetTitles) {
    let portalResults: { portal: string; candidates: Candidate[] }[]
    try {
      portalResults = await fetchCandidates(title)
    } catch (e) {
      errors.push({ query: title, error: e instanceof Error ? e.message : String(e) })
      continue
    }

    for (const { portal, candidates } of portalResults) {
      try {
        for (const job of candidates) {
          if (processed >= MAX_PROCESSED_PER_RUN) {
            deferred = true
            break outer
          }

          const id = jobKey(portal, job.company, job.title)

          // Skip postings already seen (any status, any portal) - same dedup
          // contract as ai-job-search's tools/scrape_state.py.
          const existing = await sql`SELECT id FROM jobs WHERE id = ${id}`
          if (existing.length > 0) continue

          // Lazy fetch: only now, for a job that survived dedup and the cap
          // check above, not for every candidate the search returned.
          if (portal === "nextplay" && !job.description) {
            job.description = await fetchNextplayDescription(job.id)
          }

          const result = await scoreFit(profile, { title: job.title, company: job.company, description: job.description })
          processed++

          const locationFails = result.locationVerdict === "FAIL"
          const sponsorshipFails = result.sponsorshipVerdict === "FAIL"
          if (locationFails || sponsorshipFails) {
            const reason =
              locationFails && sponsorshipFails
                ? "location and sponsorship"
                : locationFails
                  ? "location"
                  : "sponsorship"
            await sql`
              INSERT INTO jobs (id, title, company, location, url, portal, description, posted_date, status,
                                 location_verdict, sponsorship_verdict, exclusion_reason)
              VALUES (${id}, ${job.title}, ${job.company}, ${job.location}, ${job.url}, ${portal}, ${job.description ?? null},
                      ${job.posted_at ?? null}, 'excluded', ${result.locationVerdict}, ${result.sponsorshipVerdict}, ${reason})
              ON CONFLICT (id) DO NOTHING
            `
            excluded.push({ id, title: job.title, company: job.company, portal, reason })
            continue
          }

          // Preferred-location bonus (CA/Seattle/NY): added to the model's
          // fit score, not a replacement for it - the base score and
          // gaps/strengths still reflect actual fit, this just nudges
          // ranking toward a stated location preference. Recorded in
          // strengths so the boost is visible on the dashboard, not a
          // silent reordering.
          const boosted = isPreferredLocation(job.location)
          const finalScore = boosted ? Math.min(100, result.score + LOCATION_SCORE_BONUS) : result.score
          const finalVerdict = boosted ? bandFor(finalScore) : result.verdict
          const strengths = boosted ? [...result.strengths, `Preferred location (+${LOCATION_SCORE_BONUS})`] : result.strengths

          await sql`
            INSERT INTO jobs (id, title, company, location, url, portal, description, posted_date, status, rank_score, rank_verdict,
                               location_verdict, sponsorship_verdict, strengths, gaps)
            VALUES (${id}, ${job.title}, ${job.company}, ${job.location}, ${job.url}, ${portal}, ${job.description ?? null},
                    ${job.posted_at ?? null}, 'ranked', ${finalScore}, ${finalVerdict},
                    ${result.locationVerdict}, ${result.sponsorshipVerdict},
                    ${JSON.stringify(strengths)}, ${JSON.stringify(result.gaps)})
            ON CONFLICT (id) DO NOTHING
          `
          scored.push({ id, title: job.title, company: job.company, portal, score: finalScore, verdict: finalVerdict })
        }
      } catch (e) {
        errors.push({ query: `${title} (${portal})`, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }

  return NextResponse.json({ scored: scored.length, jobs: scored, excluded, errors, deferred })
}
