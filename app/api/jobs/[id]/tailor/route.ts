import { NextRequest, NextResponse } from "next/server"
import { sql, type JobRow } from "@/lib/db"
import { getResumeData } from "@/lib/resume-data"
import { tailorResume } from "@/lib/tailor"
import { renderResumePdf } from "@/lib/resume-pdf"

export const maxDuration = 60 // seconds; Vercel's cap on the Hobby plan

/**
 * Generates a tailored (draft, for-review) resume PDF for one job - never
 * sent anywhere automatically. Bullets are selected/reordered from the real
 * resume only, never reworded; the summary is checked against the resume's
 * own numbers before being trusted (see lib/tailor.ts). Open the returned
 * PDF, review it, and apply manually via the job's own posting URL.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params

  const rows = (await sql`SELECT * FROM jobs WHERE id = ${id}`) as unknown as JobRow[]
  const job = rows[0]
  if (!job) {
    return NextResponse.json({ error: "job not found" }, { status: 404 })
  }

  const resume = getResumeData()
  const tailored = await tailorResume(resume, { title: job.title, company: job.company, description: job.description ?? undefined })
  const pdf = await renderResumePdf(tailored)

  const slug = `${job.company ?? "resume"}-${job.title}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="resume-${slug}.pdf"`,
      // Draft for human review, never cached as if it were a final artifact.
      "Cache-Control": "no-store",
    },
  })
}
