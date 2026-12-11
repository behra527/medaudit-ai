/** Server answers are newest-first; display a non-mutating chronological transcript. */
export function chronologicalAnswers<T>(newestFirst: readonly T[]): T[] {
  return [...newestFirst].reverse();
}
export function nearChatBottom(
  scrollHeight: number,
  scrollTop: number,
  clientHeight: number,
  threshold = 80,
): boolean {
  return scrollHeight - scrollTop - clientHeight <= threshold;
}
