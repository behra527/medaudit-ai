import { uploadProgress } from "./uploadQueue.ts";
export type UploadReceipt = {
  id: string;
  caseId: string;
  processingState: string;
};
/** XMLHttpRequest reports actual transferred request bytes; it does not imply processing is complete. */
export function postDocument(
  path: string,
  form: FormData,
  onProgress?: (percent: number | null) => void,
): Promise<UploadReceipt> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api" + path);
    xhr.timeout = 180000;
    xhr.upload.onprogress = (e) =>
      onProgress?.(
        e.lengthComputable ? uploadProgress(e.loaded, e.total) : null,
      );
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          const data = JSON.parse(xhr.responseText);
          if (
            typeof data.id !== "string" ||
            typeof data.caseId !== "string" ||
            typeof data.processingState !== "string" ||
            path !== `/cases/${data.caseId}/documents`
          )
            throw Error();
          resolve(data as UploadReceipt);
          return;
        } catch {
          reject(
            Error(
              "Unexpected upload response. Check the document library before retrying.",
            ),
          );
          return;
        }
      }
      if (xhr.status === 401)
        window.dispatchEvent(new Event("session-expired"));
      let message = `Upload rejected (${xhr.status})`;
      try {
        const body = JSON.parse(xhr.responseText);
        if (typeof body.detail === "string") message = body.detail;
        else if (Array.isArray(body.detail))
          message = body.detail.map((x: { msg: string }) => x.msg).join("; ");
      } catch {}
      reject(Error(message));
    };
    xhr.onerror = () =>
      reject(
        Error("Connection lost. Check the document library before retrying."),
      );
    xhr.ontimeout = () =>
      reject(
        Error("Upload timed out. Check the document library before retrying."),
      );
    xhr.onabort = () =>
      reject(
        Error("Upload cancelled. Check the document library before retrying."),
      );
    xhr.send(form);
  });
}
