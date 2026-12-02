// Your actual resume content, as structured truthful source material. Read
// from RESUME_JSON (never committed - this is personal data, same pattern as
// profile.ts). Tailoring only ever selects/reorders/rephrases from this data
// - it is the ground truth a tailored resume cannot go beyond.

import { parseEnvJson } from "./env-json"

export interface ResumeExperience {
  company: string
  title: string
  dates: string // e.g. "Jul 2019 - Present"
  location?: string
  bullets: string[]
}

export interface ResumeData {
  name: string
  contact: {
    email: string
    phone?: string
    location?: string
    linkedin?: string
    github?: string
  }
  summary: string
  experience: ResumeExperience[]
  skills: Record<string, string[]> // category -> list, e.g. { "Languages": ["Java", "Python"] }
  education: string[] // one line each, e.g. "MS, Computer Science - Arizona State University, 2019"
}

const PLACEHOLDER: ResumeData = {
  name: "PLACEHOLDER - set RESUME_JSON",
  contact: { email: "set-resume-json@example.com" },
  summary: "PLACEHOLDER RESUME - set the RESUME_JSON environment variable with your real resume content.",
  experience: [],
  skills: {},
  education: [],
}

export function getResumeData(): ResumeData {
  const raw = process.env.RESUME_JSON
  if (!raw) return PLACEHOLDER
  try {
    const parsed = parseEnvJson<Partial<ResumeData>>(raw)
    if (!parsed.name || !parsed.summary || !Array.isArray(parsed.experience)) {
      throw new Error("RESUME_JSON must include at least `name`, `summary`, and `experience`")
    }
    return { ...PLACEHOLDER, ...parsed }
  } catch (e) {
    throw new Error(`RESUME_JSON is not valid: ${e instanceof Error ? e.message : String(e)}`)
  }
}
