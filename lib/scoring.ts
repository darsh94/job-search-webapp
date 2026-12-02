import type { Profile } from "./profile"
import type { Posting, ScoreResult } from "./scoring-common"
import { isProviderExhausted, scoreFitAnthropic } from "./anthropic"
import { scoreFitOpenAI } from "./openai"

/**
 * Scores a posting with Anthropic first, falling back to OpenAI only when
 * Anthropic reports it's genuinely unavailable (rate-limited, overloaded, or
 * out of credit - see isProviderExhausted). Any other Anthropic failure
 * (bad request, our own bug) is rethrown rather than silently masked by a
 * second provider call.
 *
 * Falls back only if OPENAI_API_KEY is set; otherwise the original
 * Anthropic error propagates so the cause is visible in logs instead of a
 * confusing "Missing required env var: OPENAI_API_KEY" from the fallback
 * path itself.
 */
export async function scoreFit(profile: Profile, posting: Posting): Promise<ScoreResult> {
  try {
    return await scoreFitAnthropic(profile, posting)
  } catch (error) {
    if (!isProviderExhausted(error) || !process.env.OPENAI_API_KEY) throw error
    console.warn(`Anthropic unavailable (${error instanceof Error ? error.message : error}), falling back to OpenAI`)
    return await scoreFitOpenAI(profile, posting)
  }
}

export type { ScoreResult, Posting }
