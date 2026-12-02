import { Document, Page, Text, View, StyleSheet, renderToBuffer } from "@react-pdf/renderer"
import type { TailoredResume } from "./tailor"

const styles = StyleSheet.create({
  page: { padding: 36, fontSize: 10, fontFamily: "Helvetica", color: "#1a1a1a" },
  name: { fontSize: 18, fontWeight: 700, textAlign: "center" },
  contact: { fontSize: 9, textAlign: "center", marginTop: 2, marginBottom: 10, color: "#444" },
  sectionTitle: { fontSize: 11, fontWeight: 700, marginTop: 10, marginBottom: 4, borderBottom: "1pt solid #999", paddingBottom: 2 },
  summary: { fontSize: 10, lineHeight: 1.4 },
  entryHeader: { flexDirection: "row", justifyContent: "space-between", marginTop: 6 },
  entryTitle: { fontSize: 10, fontWeight: 700 },
  entryDates: { fontSize: 9, color: "#444" },
  bullet: { fontSize: 9.5, lineHeight: 1.35, marginTop: 2, marginLeft: 10 },
  skillLine: { fontSize: 9.5, lineHeight: 1.4, marginTop: 2 },
  educationLine: { fontSize: 9.5, marginTop: 2 },
})

function ResumeDocument({ resume }: { resume: TailoredResume }) {
  const contactLine = [resume.contact.location, resume.contact.email, resume.contact.phone, resume.contact.linkedin, resume.contact.github]
    .filter(Boolean)
    .join(" · ")

  return (
    <Document>
      <Page size="LETTER" style={styles.page}>
        <Text style={styles.name}>{resume.name}</Text>
        <Text style={styles.contact}>{contactLine}</Text>

        <Text style={styles.sectionTitle}>SUMMARY</Text>
        <Text style={styles.summary}>{resume.summary}</Text>

        <Text style={styles.sectionTitle}>EXPERIENCE</Text>
        {resume.experience.map((e, i) => (
          <View key={i} wrap={false}>
            <View style={styles.entryHeader}>
              <Text style={styles.entryTitle}>
                {e.title} — {e.company}
              </Text>
              <Text style={styles.entryDates}>{e.dates}</Text>
            </View>
            {e.bullets.map((b, bi) => (
              <Text key={bi} style={styles.bullet}>
                • {b}
              </Text>
            ))}
          </View>
        ))}

        {Object.keys(resume.skills).length > 0 && (
          <>
            <Text style={styles.sectionTitle}>SKILLS</Text>
            {Object.entries(resume.skills).map(([category, items]) => (
              <Text key={category} style={styles.skillLine}>
                <Text style={{ fontWeight: 700 }}>{category}: </Text>
                {items.join(", ")}
              </Text>
            ))}
          </>
        )}

        {resume.education.length > 0 && (
          <>
            <Text style={styles.sectionTitle}>EDUCATION</Text>
            {resume.education.map((line, i) => (
              <Text key={i} style={styles.educationLine}>
                {line}
              </Text>
            ))}
          </>
        )}
      </Page>
    </Document>
  )
}

export async function renderResumePdf(resume: TailoredResume): Promise<Buffer> {
  return renderToBuffer(<ResumeDocument resume={resume} />)
}
