import OpenAI from "openai"
import type { Profile } from "./profile"
import { SCORE_TOOL_SCHEMA, SYSTEM_PROMPT, toScoreResult, userPrompt, type Posting, type ScoreResult } from "./scoring-common"

function getClient(): OpenAI {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error("Missing required env var: OPENAI_API_KEY")
  return new OpenAI({ apiKey })
}

const SCORE_TOOL: OpenAI.Chat.Completions.ChatCompletionTool = {
  type: "function",
  function: {
    name: "report_fit_score",
    description: "Report a structured fit score for a job posting against a candidate profile.",
    parameters: SCORE_TOOL_SCHEMA,
  },
}

/** Fallback path when Anthropic reports it's rate-limited/out of credit - see isProviderExhausted. */
export async function scoreFitOpenAI(profile: Profile, posting: Posting): Promise<ScoreResult> {
  const client = getClient()
  const completion = await client.chat.completions.create({
    model: "gpt-4.1",
    tools: [SCORE_TOOL],
    tool_choice: { type: "function", function: { name: "report_fit_score" } },
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: userPrompt(profile, posting) },
    ],
  })

  const toolCall = completion.choices[0]?.message.tool_calls?.[0]
  if (!toolCall || toolCall.type !== "function") {
    throw new Error("Model did not return a report_fit_score tool call")
  }
  const input = JSON.parse(toolCall.function.arguments) as {
    score: number
    strengths: string[]
    gaps: string[]
    locationVerdict: string
    sponsorshipVerdict: string
  }
  return toScoreResult(input, "openai")
}
