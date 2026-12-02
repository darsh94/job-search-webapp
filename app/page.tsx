import { connection } from "next/server"
import { sql, type JobRow } from "@/lib/db"
import { PREFERRED_LOCATION_PATTERN } from "@/lib/location-preference"

// Blocking dynamic render (no Suspense boundary): this dashboard isn't
// latency-sensitive, so a per-request DB read without a loading skeleton is
// the simpler choice over streaming it in.
export const instant = false

function verdictColor(verdict: string | null): string {
  switch (verdict) {
    case "Strong Fit":
      return "bg-emerald-100 text-emerald-800 dark:bg-emerald-900 dark:text-emerald-200"
    case "Good Fit":
      return "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200"
    case "Moderate Fit":
      return "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200"
    default:
      return "bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300"
  }
}

export default async function Home() {
  // Cache Components mode treats a page as static/cacheable by default;
  // connection() opts this one into per-request dynamic rendering so the
  // jobs list is never baked in at build time or served stale from cache.
  await connection()

  let jobs: JobRow[] = []
  let dbError: string | null = null
  try {
    // Same preferred-location definition the cron route uses for its score
    // bonus (lib/location-preference.ts) - the bonus already pushes these
    // postings up by score, and this groups them first on top of that as a
    // belt-and-suspenders display rule (matters for ties, or if a fork later
    // changes/removes the score bonus without touching this file).
    jobs = (await sql`
      SELECT * FROM jobs
      WHERE status = 'ranked'
      ORDER BY
        CASE WHEN location ~* ${PREFERRED_LOCATION_PATTERN} THEN 0 ELSE 1 END,
        rank_score DESC NULLS LAST,
        created_at DESC
      LIMIT 100
    `) as unknown as JobRow[]
  } catch (e) {
    dbError = e instanceof Error ? e.message : String(e)
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12 font-sans">
      <h1 className="text-2xl font-semibold">Job search shortlist</h1>
      <p className="mt-1 text-sm text-zinc-500">
        Discovery + ranking only — review here, then apply manually. Nothing on this page sends anything.
      </p>

      {dbError && (
        <div className="mt-8 rounded-lg border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200">
          Could not reach the database: {dbError}
          <br />
          Set <code>DATABASE_URL</code> and run <code>lib/schema.sql</code> against it first.
        </div>
      )}

      {!dbError && jobs.length === 0 && (
        <div className="mt-8 rounded-lg border border-zinc-200 p-4 text-sm text-zinc-500 dark:border-zinc-800">
          No ranked jobs yet. The cron route (<code>/api/cron/scrape-rank</code>) populates this table on its
          schedule, or trigger it manually with the <code>CRON_SECRET</code> bearer token.
        </div>
      )}

      <ul className="mt-8 divide-y divide-zinc-200 dark:divide-zinc-800">
        {jobs.map((job) => (
          <li key={job.id} className="py-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <a href={job.url} target="_blank" rel="noopener noreferrer" className="font-medium hover:underline">
                  {job.title}
                </a>
                {job.location_verdict === "FLAG" && (
                  <span title="Posting doesn't clearly say whether this is US-based/remote" className="ml-1.5 text-amber-600 dark:text-amber-400">
                    ⚠ location
                  </span>
                )}
                {job.sponsorship_verdict === "FLAG" && (
                  <span title="Posting doesn't mention H1B/visa sponsorship either way" className="ml-1.5 text-amber-600 dark:text-amber-400">
                    ⚠ sponsorship
                  </span>
                )}
                <div className="text-sm text-zinc-500">
                  {job.company ?? "Unknown company"}
                  {job.location ? ` · ${job.location}` : ""}
                  {" · "}
                  {job.portal}
                </div>
                {job.strengths && job.strengths.length > 0 && (
                  <div className="mt-1 text-xs text-zinc-500">+ {job.strengths.join("; ")}</div>
                )}
                {job.gaps && job.gaps.length > 0 && (
                  <div className="mt-1 text-xs text-zinc-500">- {job.gaps.join("; ")}</div>
                )}
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${verdictColor(job.rank_verdict)}`}>
                  {job.rank_verdict ?? "unscored"}
                </span>
                <span className="text-xs text-zinc-400">{job.rank_score ?? "—"}/100</span>
                <a
                  href={job.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-700 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  Apply →
                </a>
                <a
                  href={`/api/jobs/${job.id}/tailor`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-md border border-zinc-300 px-3 py-1 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  Tailor resume (draft)
                </a>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </main>
  )
}
