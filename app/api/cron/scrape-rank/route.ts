import { NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { getProfile } from "@/lib/profile"
import { searchFreehire, jobKey } from "@/lib/freehire"
import { scoreFit } from "@/lib/scoring"

export const maxDuration = 300 // seconds; harmless to request even on plans that cap lower

// A scoring call is a network round-trip to Anthropic (or OpenAI on
// fallback) - sequentially scoring everything a broad search returns across
// several target titles blew past even a generous maxDuration (#3: a 4-title
// profile timed out at 60s with ~40 candidate jobs). Capped here the same
// way the local /rank --limit defers rather than drops: anything beyond the
// cap just isn't recorded yet, so it's picked up fresh on the next scheduled
// run (dedup only skips jobs already in the table). The cap counts every
// scoring call made this run, including ones that end up excluded by a veto
// - an excluded job still cost a call, so it still counts against the budget
// that protects the function's time limit.
const MAX_PROCESSED_PER_RUN = 10
const FETCH_LIMIT_PER_TITLE = 10

/**
 * Discovery + ranking only - the Vercel-hosted equivalent of ai-job-search's
 * /scrape + /rank, never drafts or sends anything. Triggered by Vercel Cron
 * (see vercel.json) or manually with the CRON_SECRET bearer token.
 *
 * Hard requirements: US location and H1B/visa sponsorship.
 * - Location: FAIL excludes; FLAG (ambiguous) still ranks, visible marker -
 *   most US-remote postings are clear enough that FLAG should be rare, since
 *   the search is also filtered to countries=us at the source.
 * - Sponsorship: FAIL **or** FLAG excludes. Only an explicit PASS survives.
 *   This is a deliberately strict policy, not the usual FLAG-stays-visible
 *   pattern: most postings never mention sponsorship at all, which would be
 *   FLAG - and the requirement is "supports H1B sponsorship," which an
 *   unstated posting does not demonstrably satisfy. The tradeoff is fewer
 *   results: only postings that explicitly confirm sponsorship pass.
 */
export async function GET(request: NextRequest) {
  const authHeader = request.headers.get("authorization")
  if (authHeader !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 })
  }

  const profile = getProfile()
  const scored: { id: string; title: string; company: string | null; score: number; verdict: string }[] = []
  const excluded: { id: string; title: string; company: string | null; reason: string }[] = []
  const errors: { query: string; error: string }[] = []
  let processed = 0
  let deferred = false

  outer: for (const title of profile.targetTitles) {
    try {
      // US-only at the source: freehire tags each posting's countries facet,
      // so this is a real filter, not just a hint - cheaper than scoring a
      // job only to veto it on location afterward.
      const { jobs } = await searchFreehire(title, FETCH_LIMIT_PER_TITLE, { countries: ["us"] })
      for (const job of jobs) {
        if (processed >= MAX_PROCESSED_PER_RUN) {
          deferred = true
          break outer
        }

        const id = jobKey("freehire", job.company, job.title)

        // Skip postings already seen (any status) - same dedup contract as
        // ai-job-search's tools/scrape_state.py: /scrape never re-evaluates
        // a job it has already recorded.
        const existing = await sql`SELECT id FROM jobs WHERE id = ${id}`
        if (existing.length > 0) continue

        const result = await scoreFit(profile, { title: job.title, company: job.company, description: job.description })
        processed++

        const locationFails = result.locationVerdict === "FAIL"
        // Sponsorship excludes on FAIL *or* FLAG - stricter than location,
        // see the function-level comment above for why.
        const sponsorshipFails = result.sponsorshipVerdict === "FAIL" || result.sponsorshipVerdict === "FLAG"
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
            VALUES (${id}, ${job.title}, ${job.company}, ${job.location}, ${job.url}, 'freehire', ${job.description ?? null},
                    ${job.posted_at ?? null}, 'excluded', ${result.locationVerdict}, ${result.sponsorshipVerdict}, ${reason})
            ON CONFLICT (id) DO NOTHING
          `
          excluded.push({ id, title: job.title, company: job.company, reason })
          continue
        }

        await sql`
          INSERT INTO jobs (id, title, company, location, url, portal, description, posted_date, status, rank_score, rank_verdict,
                             location_verdict, sponsorship_verdict, strengths, gaps)
          VALUES (${id}, ${job.title}, ${job.company}, ${job.location}, ${job.url}, 'freehire', ${job.description ?? null},
                  ${job.posted_at ?? null}, 'ranked', ${result.score}, ${result.verdict},
                  ${result.locationVerdict}, ${result.sponsorshipVerdict},
                  ${JSON.stringify(result.strengths)}, ${JSON.stringify(result.gaps)})
          ON CONFLICT (id) DO NOTHING
        `
        scored.push({ id, title: job.title, company: job.company, score: result.score, verdict: result.verdict })
      }
    } catch (e) {
      errors.push({ query: title, error: e instanceof Error ? e.message : String(e) })
    }
  }

  return NextResponse.json({ scored: scored.length, jobs: scored, excluded, errors, deferred })
}
