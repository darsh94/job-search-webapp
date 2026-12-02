// Shared between the cron route (score bonus) and the dashboard (sort
// order), so both apply the exact same definition of "preferred location."
// Written as a POSIX ERE string so the same pattern works unmodified as a
// Postgres `~*` operand and as a JS RegExp source.
export const PREFERRED_LOCATION_PATTERN = "(,\\s*CA\\b)|california|seattle|(,\\s*NY\\b)|new york|nyc"

const preferredLocationRegex = new RegExp(PREFERRED_LOCATION_PATTERN, "i")

export function isPreferredLocation(location: string | null | undefined): boolean {
  return !!location && preferredLocationRegex.test(location)
}

// Added to rank_score (clamped to 100) when isPreferredLocation is true.
export const LOCATION_SCORE_BONUS = 10
