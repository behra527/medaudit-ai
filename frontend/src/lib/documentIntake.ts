// Local synthetic file validation; server must independently validate content and enforce scope.
export async function readIntake(file: File) {
  const ext = file.name.toLowerCase().split(".").pop();
  if (ext !== "pdf" && ext !== "txt")
    throw Error("Only PDF and TXT files are supported.");
  if (!file.size || file.size > 15 * 1024 * 1024)
    throw Error("File must be non-empty and no larger than 15 MB.");
  const bytes = await file.arrayBuffer();
  let text = "";
  if (ext === "pdf") {
    const signature = new TextDecoder().decode(bytes.slice(0, 5));
    if (signature !== "%PDF-")
      throw Error("File does not contain a valid PDF header.");
    if (
      file.type &&
      file.type !== "application/pdf" &&
      file.type !== "application/octet-stream"
    )
      throw Error("PDF file type does not match its extension.");
  } else {
    if (
      file.type &&
      file.type !== "text/plain" &&
      file.type !== "application/octet-stream"
    )
      throw Error("TXT file type does not match its extension.");
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw Error("TXT documents must contain valid UTF-8 text.");
    }
    if (text.includes("\0") || !text.trim())
      throw Error("TXT file must contain non-empty text.");
  }
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return {
    bytes,
    text,
    ext,
    checksum: Array.from(new Uint8Array(digest), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join(""),
  };
}
