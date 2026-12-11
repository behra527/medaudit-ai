/** Search only the documents provided by the selected case. Scores are keyword coverage, not semantic similarity. */
export function searchEvidence(documents, query) {
  const terms = [
    ...new Set(query.toLowerCase().trim().split(/\s+/).filter(Boolean)),
  ];
  if (!terms.length) return [];
  return documents
    .flatMap((doc) =>
      doc.spans.map((span) => ({
        spanId: span.id,
        documentId: doc.id,
        documentTitle: doc.title,
        page: span.page,
        section: span.section,
        text: span.sourceText,
        score:
          terms.filter((term) =>
            `${span.sourceText} ${span.section}`.toLowerCase().includes(term),
          ).length / terms.length,
        category: "Source evidence",
      })),
    )
    .filter((result) => result.score > 0)
    .sort((a, b) => b.score - a.score);
}
export function csvCell(value) {
  const text = String(value ?? "");
  return (
    '"' +
    (/^[\s]*[=+@-]/.test(text) ? "'" + text : text).replace(/"/g, '""') +
    '"'
  );
}
export function filterFindings(findings, filter, query) {
  const q = query.trim().toLowerCase();
  return findings.filter(
    (f) =>
      (filter === "all" ||
        (filter === "unreviewed"
          ? ["unreviewed", "requires_clarification"].includes(f.reviewStatus)
          : ["expected_change", "not_applicable"].includes(f.reviewStatus))) &&
      `${f.title} ${f.description} ${f.ruleId}`.toLowerCase().includes(q),
  );
}
