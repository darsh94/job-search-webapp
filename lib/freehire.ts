// Client for freehire.me's public job-search API - the same zero-auth
// endpoint ai-job-search's freehire-search portal CLI uses
// (.agents/skills/freehire-search/cli/src/commands/search.ts), ported here
// since Vercel functions can't shell out to that CLI.
//
// Real response shape, confirmed against a live call (2026-12-02):
//   { "data": [ { public_slug, title, company, location, description (raw
//     HTML), apply_url, url (often empty), posted_at, ... } ],
//     "meta": { total, limit, offset } }
// NOT the { results, meta.count } shape the portal-skill contract describes
// for the CLI's *own* output - that shape is the CLI's transformation of
// this response, not freehire's raw API, and assuming they matched without
// checking live silently returned zero jobs with no error (#1).

const BASE_URL = "https://freehire.me"
const SEARCH_PATH = "/api/v1/jobs/search"
const UA = "Mozilla/5.0 (compatible; job-search-webapp/1.0)"

interface RawFreehireJob {
  public_slug: string
  title: string
  company: string | null
  location: string | null
  url: string
  apply_url: string
  description?: string
  posted_at: string | null
}

interface RawSearchResponse {
  data: RawFreehireJob[]
  meta: { total: number; limit: number; offset: number }
}

export interface FreehireJob {
  id: string
  title: string
  company: string | null
  location: string | null
  url: string
  posted_at: string | null
  description?: string
}

export interface FreehireSearchResult {
  jobs: FreehireJob[]
  total: number
}

// Written entirely with \u / \u{} escapes - no literal invisible Unicode
// characters in the source. The original version of this file had them
// pasted in literally, which silently corrupted into a run of visible ASCII
// (ending up matching and stripping ordinary spaces - #2) somewhere in
// transcription; escapes can't suffer that failure mode.
/** Characters a human reader of the posting never sees but a model does. Same set as the CLI's. */
const INVISIBLE_CHARS =
  /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFE00-\uFE0F\uFEFF\u{E0000}-\u{E007F}\u{E0100}-\u{E01EF}]/gu

export function stripInvisible(value: string): string {
  return value.replace(INVISIBLE_CHARS, "")
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
}

/**
 * freehire's description field is raw HTML. Strips <script>/<style> blocks
 * wholesale (never rendered, so their text is never part of what a human
 * reader of the posting saw), then every remaining tag, then decodes
 * entities and collapses whitespace. Not the full hidden-element-aware
 * sanitizer linkedin-search's helpers.ts uses (display:none spans, etc.) -
 * proportionate to a job-board description field rather than arbitrary
 * scraped markup, but still strips the most obvious injection vector.
 */
function htmlToText(html: string): string {
  const withoutScripts = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, "")
  const withBreaks = withoutScripts.replace(/<\s*(br|\/p|\/div|\/li)\s*\/?>/gi, "\n")
  const stripped = withBreaks.replace(/<[^>]*>/g, " ")
  return decodeHtmlEntities(stripped).replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim()
}

export async function searchFreehire(
  query: string,
  limit = 25,
  opts: { countries?: string[] } = {},
): Promise<FreehireSearchResult> {
  const params = new URLSearchParams({ q: query, limit: String(limit) })
  if (opts.countries?.length) params.set("countries", opts.countries.join(","))
  const response = await fetch(`${BASE_URL}${SEARCH_PATH}?${params.toString()}`, {
    headers: { "User-Agent": UA, Accept: "application/json" },
    signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) {
    throw new Error(`freehire search failed: ${response.status} ${response.statusText}`)
  }
  const body = (await response.json()) as RawSearchResponse
  const jobs: FreehireJob[] = (body.data ?? []).map((j) => ({
    id: j.public_slug,
    title: stripInvisible(j.title ?? ""),
    company: j.company ? stripInvisible(j.company) : null,
    location: j.location ? stripInvisible(j.location) : null,
    url: j.apply_url || j.url || `${BASE_URL}/job/${j.public_slug}`,
    posted_at: j.posted_at,
    description: j.description ? stripInvisible(htmlToText(j.description)) : undefined,
  }))
  return { jobs, total: body.meta?.total ?? jobs.length }
}

/** Stable dedup key, same shape as ai-job-search's local job_key.py convention. */
export function jobKey(portal: string, company: string | null, title: string): string {
  const slug = (s: string) =>
    s
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
  return `${portal}:${slug(company ?? "unknown")}:${slug(title)}`
}
