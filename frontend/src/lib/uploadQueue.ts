export function validateUploadMeta(
  file: { name: string; size: number },
  limitMB: number,
) {
  if (!/\.(pdf|txt|png|jpe?g)$/i.test(file.name))
    return "Only PDF, TXT, PNG and JPEG files are supported.";
  if (!file.size) return "The file is empty.";
  if (file.size > limitMB * 1024 * 1024)
    return `File exceeds the ${limitMB} MB upload limit.`;
  return "";
}
export function uploadProgress(loaded: number, total: number) {
  return total > 0
    ? Math.max(0, Math.min(100, Math.round((loaded / total) * 100)))
    : null;
}

export function replacementCandidates<
  T extends {
    id: string;
    type: string;
    processingState: string;
    replacesDocumentId?: string | null;
    supersededByDocumentId?: string | null;
  },
>(documents: T[], type: string, claimed: string[] = []): T[] {
  return documents.filter(
    (d) =>
      d.type === type &&
      ["indexed", "rejected"].includes(d.processingState) &&
      !d.supersededByDocumentId &&
      !claimed.includes(d.id) &&
      !documents.some(
        (x) =>
          x.replacesDocumentId === d.id && x.processingState !== "rejected",
      ),
  );
}
