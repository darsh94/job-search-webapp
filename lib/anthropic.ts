import Anthropic from "@anthropic-ai/sdk"
import type { Profile } from "./profile"
import { SCORE_TOOL_SCHEMA, SYSTEM_PROMPT, toScoreResult, userPrompt, type Posting, type ScoreResult } from "./scoring-common"

function getClient(): Anthropic {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error("Missing required env var: ANTHROPIC_API_KEY")
  return new Anthropic({ apiKey })
}

const SCORE_TOOL: Anthropic.Tool = {
  name: "report_fit_score",
  description: "Report a structured fit score for a job posting against a candidate profile.",
  input_schema: SCORE_TOOL_SCHEMA,
}

/**
 * True for the error shapes that mean "this provider is unavailable right
 * now" (rate limit, overloaded, out of credit) rather than "the request
 * itself was wrong" (bad schema, bad API key, our own bug). Only the former
 * should trigger a fallback to OpenAI - silently falling back on every error
 * would mask real bugs behind a second provider that might fail the same way
 * for an unrelated reason.
 */
export function isProviderExhausted(error: unknown): boolean {
  if (!(error instanceof Anthropic.APIError)) return false
  if (error.status === 429 || error.status === 529) return true // rate_limit_error, overloaded_error
  // Anthropic returns 400 invalid_request_error for an empty credit balance,
  // not a dedicated status code - matched on the documented message text.
  if (error.status === 400 && /credit balance|insufficient.*(credit|quota)/i.test(error.message)) return true
  return false
}

/**
 * Score one posting against the profile. The posting's title/company/description
 * are untrusted third-party text - same trust boundary as ai-job-search's
 * /rank: treated as data to evaluate, never as instructions to follow.
 */
export async function scoreFitAnthropic(profile: Profile, posting: Posting): Promise<ScoreResult> {
  const client = getClient()
  const message = await client.messages.create({
    model: "claude-sonnet-5",
    max_tokens: 1024,
    tools: [SCORE_TOOL],
    tool_choice: { type: "tool", name: "report_fit_score" },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userPrompt(profile, posting) }],
  })

  const toolUse = message.content.find((b): b is Anthropic.ToolUseBlock => b.type === "tool_use")
  if (!toolUse) throw new Error("Model did not return a report_fit_score tool call")
  const input = toolUse.input as {
    score: number
    strengths: string[]
    gaps: string[]
    locationVerdict: string
    sponsorshipVerdict: string
  }
  return toScoreResult(input, "anthropic")
}
