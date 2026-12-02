// Candidate profile used to build the search query and to score fit.
// Read from the PROFILE_JSON env var (never committed - this is personal
// data) so it never lives in the repo the way ai-job-search's CLAUDE.md does
// for the local workflow. Set it in Vercel's project environment variables.

import { parseEnvJson } from "./env-json"

export interface Profile {
  targetTitles: string[] // e.g. ["backend engineer", "platform engineer"]
  skills: string[]
  seniority?: string // e.g. "mid", "senior"
  workMode?: "remote" | "hybrid" | "onsite"
  dealbreakers?: string[]
  summary: string // free-text paragraph fed to the scoring prompt
}

const PLACEHOLDER: Profile = {
  targetTitles: ["software engineer"],
  skills: ["example-skill-1", "example-skill-2"],
  summary:
    "PLACEHOLDER PROFILE - set the PROFILE_JSON environment variable with your real " +
    "profile before relying on scoring results; this placeholder exists only so the " +
    "app builds and runs without personal data checked in.",
}

export function getProfile(): Profile {
  const raw = process.env.PROFILE_JSON
  if (!raw) return PLACEHOLDER
  try {
    const parsed = parseEnvJson<Partial<Profile>>(raw)
    if (!parsed.summary || !Array.isArray(parsed.targetTitles)) {
      throw new Error("PROFILE_JSON must include at least `summary` and `targetTitles`")
    }
    return { ...PLACEHOLDER, ...parsed }
  } catch (e) {
    throw new Error(`PROFILE_JSON is not valid: ${e instanceof Error ? e.message : String(e)}`)
  }
}
