import { neon, type NeonQueryFunction } from "@neondatabase/serverless"

let cached: NeonQueryFunction<false, false> | null = null

// Lazy: Next's build-time page-data collection imports this module without
// real env vars present, so eagerly reading DATABASE_URL at module load would
// fail the build itself. The error only surfaces when a request actually
// queries the database.
function getSql(): NeonQueryFunction<false, false> {
  if (cached) return cached
  const url = process.env.DATABASE_URL
  if (!url) throw new Error("Missing required env var: DATABASE_URL")
  cached = neon(url)
  return cached
}

// Tagged-template proxy so call sites keep writing `sql\`...\`` unchanged;
// the real client (and its env-var check) is only constructed on first call.
export const sql: NeonQueryFunction<false, false> = ((...args: Parameters<NeonQueryFunction<false, false>>) =>
  getSql()(...args)) as NeonQueryFunction<false, false>

export interface JobRow {
  id: string
  title: string
  company: string | null
  location: string | null
  url: string
  portal: string
  description: string | null
  posted_date: string | null
  deadline: string | null
  status: "new" | "ranked" | "applied" | "expired" | "unreachable" | "excluded"
  rank_score: number | null
  rank_verdict: string | null
  guard: string | null
  language_gate: string | null
  location_verdict: string | null
  sponsorship_verdict: string | null
  exclusion_reason: string | null
  strengths: string[] | null
  gaps: string[] | null
  created_at: string
  updated_at: string
}
