import { requestId as newRequestId } from "../../lib/requestId";
import { useRef, useState, type FormEvent } from "react";
import {
  UploadCloud,
  FileText,
  Trash2,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { Modal } from "../ui/Modal";
import { useApp } from "../../context/AppContext";
import type { DocumentType } from "../../types";
import {
  validateUploadMeta,
  replacementCandidates,
} from "../../lib/uploadQueue";
type Item = {
  id: string;
  file: File;
  type: DocumentType | "";
  replaces: string;
  mode: "new" | "replace";
  state: "ready" | "uploading" | "accepted" | "failed";
  progress: number | null;
  documentId?: string;
  error?: string;
};
const types: [DocumentType, string][] = [
  ["admission_note", "Admission note"],
  ["medication_list", "Medication list"],
  ["discharge_summary", "Discharge summary"],
];
export function DocumentUploadModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const { uploadDocument, selectedCase, uploadLimitMB, documents, jobs } =
    useApp();
  const [items, setItems] = useState<Item[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const picker = useRef<HTMLInputElement>(null);
  const add = (files: FileList | File[]) => {
    if (lock.current) return;
    const next: Item[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      const msg = validateUploadMeta(file, uploadLimitMB);
      if (msg) errors.push(`${file.name}: ${msg}`);
      else
        next.push({
          id: newRequestId(),
          file,
          type: "",
          replaces: "",
          mode: "new",
          state: "ready",
          progress: 0,
        });
    }
    setItems((old) => [...old, ...next]);
    setError(errors.join(" · "));
  };
  const update = (id: string, patch: Partial<Item>) =>
    setItems((old) => old.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (lock.current) return;
    if (
      items.some(
        (i) =>
          i.state !== "accepted" &&
          (!i.type || (i.mode === "replace" && !i.replaces)),
      )
    ) {
      setError(
        "Select a category and a previous document for every replacement.",
      );
      return;
    }
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      for (const item of items.filter(
        (i) => i.state === "ready" || i.state === "failed",
      )) {
        update(item.id, { state: "uploading", error: "", progress: 0 });
        try {
          const receipt = await uploadDocument(
            item.file,
            item.type as DocumentType,
            item.replaces || undefined,
            (percent) => update(item.id, { progress: percent }),
          );
          update(item.id, {
            state: "accepted",
            progress: 100,
            documentId: receipt.id,
          });
        } catch (e) {
          update(item.id, { state: "failed", error: String(e) });
        }
      }
    } finally {
      lock.current = false;
      setBusy(false);
    }
  };
  const close = () => {
    if (lock.current) return;
    setItems([]);
    setError("");
    onClose();
  };
  const pending = items.filter(
    (i) => i.state === "ready" || i.state === "failed",
  ).length;
  return (
    <Modal
      isOpen={isOpen}
      onClose={close}
      title="Upload clinical documents"
      subtitle={`${selectedCase.caseCode} · Local document intake`}
      maxWidth="max-w-3xl"
    >
      <form className="upload-form" onSubmit={submit}>
        <div
          className="upload-drop"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            add(e.dataTransfer.files);
          }}
        >
          <UploadCloud size={34} />
          <strong>Drop clinical files here</strong>
          <p>
            PDF, TXT, PNG or JPEG · {uploadLimitMB} MB per file · synthetic
            records only
          </p>
          <input
            ref={picker}
            type="file"
            className="sr-only"
            aria-label="Select documents"
            accept=".pdf,.txt,.png,.jpg,.jpeg"
            multiple
            disabled={busy}
            onChange={(e) => {
              if (e.target.files) add(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            className="df-button"
            disabled={busy}
            onClick={() => picker.current?.click()}
          >
            Browse files
          </button>
        </div>
        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}
        <div className="upload-list">
          {items.map((item) => (
            <article className="upload-item" key={item.id}>
              <div className="upload-item-head">
                <FileText size={20} />
                <div>
                  <strong>{item.file.name}</strong>
                  <small>
                    {Math.ceil(item.file.size / 1024)} KB ·{" "}
                    {item.state === "accepted"
                      ? "Accepted; server processing queued"
                      : item.state === "uploading"
                        ? "Transferring to server"
                        : item.state === "failed"
                          ? "Upload failed"
                          : "Ready to upload"}
                  </small>
                </div>
                {item.state === "accepted" ? (
                  <CheckCircle2 size={20} color="#26734d" />
                ) : (
                  <button
                    className="df-button icon-only"
                    type="button"
                    aria-label={`Remove ${item.file.name}`}
                    disabled={busy}
                    onClick={() =>
                      setItems((old) => old.filter((x) => x.id !== item.id))
                    }
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </div>
              <div className="upload-meta">
                <label>
                  Document type
                  <select
                    disabled={busy || item.state === "accepted"}
                    value={item.type}
                    onChange={(e) =>
                      update(item.id, {
                        type: e.target.value as DocumentType,
                        replaces: "",
                      })
                    }
                  >
                    <option value="">Select category</option>
                    {types.map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Upload mode
                  <select
                    value={item.mode}
                    disabled={busy || item.state === "accepted"}
                    onChange={(e) =>
                      update(item.id, {
                        mode: e.target.value as Item["mode"],
                        replaces: "",
                      })
                    }
                  >
                    <option value="new">New document (v1)</option>
                    <option value="replace">
                      New version (replace existing)
                    </option>
                  </select>
                </label>
                {item.mode === "replace" && (
                  <label>
                    Existing document to replace
                    <select
                      required
                      value={item.replaces}
                      disabled={busy || item.state === "accepted"}
                      onChange={(e) =>
                        update(item.id, { replaces: e.target.value })
                      }
                    >
                      <option value="">Select existing document</option>
                      {replacementCandidates(
                        documents,
                        item.type,
                        items
                          .filter((x) => x.id !== item.id)
                          .map((x) => x.replaces),
                      ).map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.title} · v{d.version || 1} · {d.processingState} ·{" "}
                          {d.id.slice(0, 8)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              {item.documentId && (
                <p className="muted-note" role="status">
                  Server status:{" "}
                  {documents.find((d) => d.id === item.documentId)
                    ?.processingState || "queued"}
                  {jobs.find(
                    (j) =>
                      j.documentId === item.documentId && j.status === "failed",
                  )?.errorMessage
                    ? ` — ${jobs.find((j) => j.documentId === item.documentId && j.status === "failed")?.errorMessage}`
                    : ""}
                </p>
              )}
              {item.replaces && (
                <p className="muted-note">
                  Replacement selected: version{" "}
                  {(documents.find((d) => d.id === item.replaces)?.version ||
                    1) + 1}
                  . Previous original and history are preserved. An indexed
                  parent remains active until the replacement is successfully
                  processed.
                </p>
              )}
              {item.state === "uploading" && (
                <div className="transfer-progress" role="status">
                  <progress
                    aria-label={`Upload ${item.file.name}`}
                    value={item.progress ?? undefined}
                    max={100}
                  />
                  <small>
                    {item.progress === 100
                      ? "Waiting for server acceptance…"
                      : item.progress === null
                        ? "Transferring…"
                        : `${item.progress}% transferred`}
                  </small>
                </div>
              )}
              {item.error && (
                <div className="auth-error" role="alert">
                  <AlertCircle size={15} />
                  {item.error}
                </div>
              )}
            </article>
          ))}
        </div>
        <p className="muted-note">
          Each accepted file is queued independently. Failed files can be
          retried; accepted files are not submitted again. The server validates
          every document.
        </p>
        <div className="dialog-actions">
          <button
            type="button"
            className="df-button"
            onClick={close}
            disabled={busy}
          >
            {items.some((i) => i.state === "accepted") ? "Done" : "Cancel"}
          </button>
          <button
            type="submit"
            className="df-button primary"
            disabled={
              busy ||
              !pending ||
              items.some(
                (i) =>
                  i.state !== "accepted" &&
                  (!i.type || (i.mode === "replace" && !i.replaces)),
              )
            }
          >
            {busy
              ? "Uploading…"
              : `Upload ${pending || ""} ${pending === 1 ? "file" : "files"}`}
          </button>
        </div>
      </form>
    </Modal>
  );
}
