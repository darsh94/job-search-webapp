/**
 * Parses a single-line-JSON env var leniently. Pasting multi-line JSON into
 * Vercel's env var input (or a terminal that wraps/reflows text) can leave a
 * literal newline/CR/tab byte inside what was meant to be one line - that is
 * invalid per the JSON spec ("bad control character in string literal") even
 * though the content is otherwise correct. Collapsing raw control whitespace
 * to a single space before parsing fixes exactly that paste artifact, at the
 * cost of not preserving an intentionally-embedded literal newline in a text
 * field - an acceptable tradeoff for a profile/resume summary string.
 */
export function parseEnvJson<T>(raw: string): T {
  const normalized = raw.replace(/[\r\n\t]+/g, " ")
  return JSON.parse(normalized) as T
}
