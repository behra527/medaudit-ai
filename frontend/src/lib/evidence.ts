/** Backend stores Unicode code-point offsets. Never guess a source match. */
export function evidenceParts(
  content: string,
  span: { startOffset: number; endOffset: number; sourceText: string },
) {
  const chars = Array.from(content),
    { startOffset: start, endOffset: end, sourceText } = span;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end <= start ||
    end > chars.length ||
    !sourceText
  )
    return null;
  const quote = chars.slice(start, end).join("");
  if (quote !== sourceText) return null;
  return {
    before: chars.slice(0, start).join(""),
    quote,
    after: chars.slice(end).join(""),
  };
}
