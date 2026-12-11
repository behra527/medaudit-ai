import { useState, useEffect, type ReactNode } from "react";
import { api } from "../lib/api";
import { useApp } from "../context/AppContext";
import { DocumentViewer } from "../components/clinical/DocumentViewer";
import { GroundedQAPanel } from "../components/clinical/GroundedQAPanel";
import { DocumentUploadModal } from "../components/clinical/DocumentUploadModal";

import { Modal } from "../components/ui/Modal";
import { UploadCloud, ShieldCheck, Search } from "lucide-react";
import type { ClinicalDocument, SourceSpan } from "../types";
export function Page({
  title,
  description,
  children,
  action,
}: {
  title: string;
  description: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="content-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MedAudit AI / Local workspace</div>
          <h1>{title}</h1>
          <p>{description}</p>
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}
export function Notice({ children }: { children: ReactNode }) {
  return (
    <div className="notice-panel">
      <ShieldCheck size={20} />
      <div>{children}</div>
    </div>
  );
}
export { DataTable as Table } from "../components/ui/DataTable";
import { DataTable as Table } from "../components/ui/DataTable";
export function UploadView() {
  const { selectedCase, uploadLimitMB, setCurrentNavTab, jobs } = useApp();
  const [open, setOpen] = useState(false);
  const closed = ["archived", "completed"].includes(selectedCase.status);
  return (
    <Page
      title="Upload Documents"
      description="Add synthetic PDF, TXT, PNG or JPEG files to the active case."
    >
      <Notice>
        Files are uploaded to the local server and processed in the background.
        Synthetic records only.
      </Notice>
      <div className="surface-panel upload-zone">
        <UploadCloud size={42} />
        <h2>Upload clinical documents</h2>
        <p>
          Active case: {selectedCase.caseCode} · PDF, TXT, PNG or JPEG · up to{" "}
          {uploadLimitMB} MB
        </p>
        {closed ? (
          <>
            <p role="status">
              This case is read-only. Reopen it from Audit Reports before
              uploading; existing finalized reports are preserved.
            </p>
            <button
              className="df-button"
              onClick={() => setCurrentNavTab("reports")}
            >
              Open Audit Reports
            </button>
            <button
              className="df-button"
              onClick={() => setCurrentNavTab("cases")}
            >
              Choose another case
            </button>
          </>
        ) : (
          <button className="df-button primary" onClick={() => setOpen(true)}>
            Select document
          </button>
        )}
        {jobs
          .filter((j) => j.caseId === selectedCase.id && j.status === "failed")
          .map((j) => (
            <p role="alert" key={j.id}>
              {j.taskName}: {j.errorMessage || "Processing failed"}. Open
              Document Library to inspect or retry.
            </p>
          ))}
      </div>
      <DocumentUploadModal isOpen={open} onClose={() => setOpen(false)} />
      <LibraryView embedded />
    </Page>
  );
}
export function LibraryView({ embedded = false }: { embedded?: boolean }) {
  const {
    documents,
    selectedCase,
    setActiveDocType,
    setActiveSpanHighlight,
    refresh,
  } = useApp();
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("all");
  const [preview, setPreview] = useState(false);
  const [ascending, setAscending] = useState(true);
  const filtered = documents
    .filter(
      (d) =>
        (kind === "all" || d.type === kind) &&
        `${d.title} ${d.processingState}`
          .toLowerCase()
          .includes(q.toLowerCase()),
    )
    .sort((a, b) => (ascending ? 1 : -1) * a.title.localeCompare(b.title));
  const show = (d: ClinicalDocument) => {
    setActiveDocType(d.id);
    setActiveSpanHighlight(null);
    setPreview(true);
  };
  const body = (
    <>
      {error && (
        <div role="alert" className="auth-error">
          {error}
        </div>
      )}
      <div className="sky-toolbar">
        <label className="search-control">
          <Search size={17} />
          <input
            aria-label="Search documents"
            placeholder="Search documents"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </label>
        <select
          aria-label="Document type"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
        >
          <option value="all">All types</option>
          {["admission_note", "medication_list", "discharge_summary"].map(
            (v) => (
              <option key={v}>{v}</option>
            ),
          )}
        </select>
        <button className="df-button" onClick={() => setAscending(!ascending)}>
          Name {ascending ? "↑" : "↓"}
        </button>
      </div>
      <Table
        headers={[
          "Document",
          "Version",
          "Type",
          "State",
          "Pages",
          "Uploaded",
          "Action",
        ]}
        rows={filtered.map((d) => [
          d.title,
          d.version || 1,
          d.type.replaceAll("_", " "),
          d.supersededByDocumentId
            ? `Superseded · ${d.rejectionReason || "Previous version retained"}`
            : d.rejectionReason
              ? `${d.processingState}: ${d.rejectionReason}`
              : d.processingState,
          d.pageCount || "Unknown",
          d.uploadedAt,
          <div className="user-actions">
            <button className="df-button" onClick={() => show(d)}>
              Open document
            </button>
            {d.replacesDocumentId && (
              <button
                className="df-button"
                onClick={() => {
                  const parent = documents.find(
                    (x) => x.id === d.replacesDocumentId,
                  );
                  if (parent) show(parent);
                }}
                disabled={!documents.some((x) => x.id === d.replacesDocumentId)}
              >
                Previous version
              </button>
            )}
            {d.processingState === "failed" &&
              !["completed", "archived"].includes(selectedCase.status) && (
                <button
                  className="df-button"
                  onClick={async () => {
                    const reason = window.prompt(
                      "Reason for excluding this failed document (original retained)",
                    );
                    if (!reason?.trim()) return;
                    try {
                      await api("/documents/" + d.id + "/reject", "POST", {
                        reason,
                      });
                      await refresh();
                      setError("");
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >
                  Exclude failed file
                </button>
              )}
            {["indexed", "queued"].includes(d.processingState) &&
              !["completed", "archived"].includes(selectedCase.status) && (
                <button
                  className="df-button"
                  onClick={async () => {
                    const reason = window.prompt(
                      "Reason for withdrawing this source (original and audit history retained)",
                    );
                    if (!reason?.trim()) return;
                    try {
                      await api("/documents/" + d.id + "/withdraw", "POST", {
                        reason,
                      });
                      await refresh();
                      setError("");
                    } catch (e) {
                      setError(String(e));
                    }
                  }}
                >
                  Withdraw
                </button>
              )}
          </div>,
        ])}
      />
      <Modal
        isOpen={preview}
        onClose={() => setPreview(false)}
        title="Clinical document preview"
        subtitle="Synthetic records · original stored on local server"
      >
        <div className="document-pane">
          <DocumentViewer />
        </div>
      </Modal>
    </>
  );
  return embedded ? (
    <section className="embedded-list">
      <h2>Case documents</h2>
      {body}
    </section>
  ) : (
    <Page
      title="Document Library"
      description={`Documents within ${selectedCase.caseCode}.`}
    >
      {body}
    </Page>
  );
}
export function ExtractionView() {
  const {
    documents,
    selectedCase,
    setActiveDocType,
    setActiveSpanHighlight,
    setCurrentNavTab,
  } = useApp();
  const [q, setQ] = useState("");
  const spans = documents
    .filter((d) => d.processingState === "indexed")
    .flatMap((d) => d.spans)
    .filter((s) =>
      `${s.sourceText} ${s.section}`.toLowerCase().includes(q.toLowerCase()),
    );
  const facts = documents
    .filter((d) => d.processingState === "indexed")
    .flatMap((d) => d.facts || [])
    .filter((f) =>
      `${f.name} ${f.value}`.toLowerCase().includes(q.toLowerCase()),
    );
  return (
    <Page
      title="Clinical Extraction"
      description="Inspect the original source spans available in this synthetic case."
    >
      <Notice>
        Extracted source spans are linked to the original document. Rule-based
        clinical facts are unverified until human review. Uncertain values are
        not interpreted as confirmed doses.
      </Notice>
      <label className="search-control">
        <Search size={18} />
        <input
          placeholder="Search source spans"
          aria-label="Search source spans"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <h2>Recorded case information</h2>
      <Notice>
        Explicit source labels only; conflicting values are not resolved
        automatically.
      </Notice>
      <Table
        headers={["Field", "Recorded value"]}
        rows={[
          ["Age", selectedCase.age || "Not specified"],
          ["Gender", selectedCase.gender],
          ["Diagnosis", selectedCase.primaryDiagnosis],
          ["Admission date", selectedCase.admissionDate],
          ["Discharge date", selectedCase.dischargeDate],
        ]}
      />
      <h2>Extracted clinical fields</h2>
      <Table
        headers={[
          "Field",
          "Strength",
          "Recorded dose/value",
          "Normalized value",
          "Frequency",
          "Route",
          "Context",
          "Source",
          "Status",
        ]}
        rows={facts.map((f) => [
          f.name,
          f.strength || "—",
          f.value,
          f.normalized || "—",
          f.frequency || "—",
          f.route || "—",
          f.context || "—",
          <button
            className="text-action"
            onClick={() => {
              setActiveDocType(f.span.documentId);
              setActiveSpanHighlight(f.span);
              setCurrentNavTab("evidence");
            }}
          >
            {f.span.documentTitle} · p.{f.span.page}
          </button>,
          f.status,
        ])}
      />
      <h2>Source passages</h2>
      <Table
        headers={["Document", "Section", "Page", "Source text", "Action"]}
        rows={spans.map((s) => [
          s.documentTitle,
          s.section,
          s.page,
          s.sourceText,
          <button
            className="df-button"
            onClick={() => {
              setActiveDocType(s.documentId);
              setActiveSpanHighlight(s);
              setCurrentNavTab("evidence");
            }}
          >
            Verify
          </button>,
        ])}
      />
    </Page>
  );
}
export function AssistantView() {
  return (
    <div className="content-page assistant-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">AI intelligence / Case evidence</div>
          <h1>Medical AI Assistant</h1>
          <p>
            Ask questions about the selected case and verify the original
            evidence.
          </p>
        </div>
      </div>
      <div className="qa-pane assistant-pane">
        <GroundedQAPanel />
      </div>
    </div>
  );
}
export function ComparisonView() {
  const {
    documents,
    findings,
    setActiveDocType,
    setActiveSpanHighlight,
    setSelectedFindingId,
    setCurrentNavTab,
  } = useApp();
  const [a, setA] = useState(documents[0]?.id || "");
  const [b, setB] = useState(documents[1]?.id || "");
  const open = (s: SourceSpan, id: string) => {
    setActiveDocType(s.documentId);
    setActiveSpanHighlight(s);
    setSelectedFindingId(id);
    setCurrentNavTab("evidence");
  };
  const matches = findings.filter(
    (f) =>
      a !== b &&
      [f.admissionEvidence.documentId, f.dischargeEvidence.documentId].includes(
        a,
      ) &&
      [f.admissionEvidence.documentId, f.dischargeEvidence.documentId].includes(
        b,
      ),
  );
  return (
    <Page
      title="Document Comparison"
      description="Compare two source documents within the selected case."
    >
      <div className="compare-grid">
        {[a, b].map((id, i) => (
          <section className="surface-panel comparison-card" key={i}>
            <label>
              Document {i ? "B" : "A"}
              <select
                value={id}
                onChange={(e) =>
                  i ? setB(e.target.value) : setA(e.target.value)
                }
              >
                <option value="">Select document</option>
                {documents.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.title}
                  </option>
                ))}
              </select>
            </label>
            <pre>
              {documents.find((d) => d.id === id)?.content ||
                "No document selected"}
            </pre>
          </section>
        ))}
      </div>
      <section className="surface-panel padded-panel">
        <h2>Findings for this pair</h2>
        {a === b ? (
          <p>Choose two different documents.</p>
        ) : matches.length ? (
          matches.map((f) => (
            <div className="compare-finding" key={f.id}>
              <strong>{f.title}</strong>
              <p>{f.description}</p>
              <div className="compare-grid">
                {[f.admissionEvidence, f.dischargeEvidence].map((s) => (
                  <div className="evidence-panel" key={s.id}>
                    <blockquote>{s.sourceText}</blockquote>
                    <button
                      className="text-action"
                      onClick={() => open(s, f.id)}
                    >
                      {s.documentTitle} · page {s.page}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ))
        ) : (
          <p>
            No findings for this pair yet. Check document processing status.
          </p>
        )}
      </section>
    </Page>
  );
}
export function ReportsView() {
  const { selectedCase, findings, reviewEvents, documents, jobs, refresh } =
    useApp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [previewUrl, setPreviewUrl] = useState("");
  useEffect(
    () => () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
    },
    [previewUrl],
  );
  const [historical, setHistorical] = useState<
    (import("../types").Finding & {
      retired?: boolean;
      retiredReason?: string;
    })[]
  >([]);
  useEffect(() => {
    let alive = true;
    api<typeof historical>(`/cases/${selectedCase.id}/findings/history`)
      .then((x) => {
        if (alive) setHistorical(x);
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [
    selectedCase.id,
    documents.map((d) => d.id + ":" + d.processingState).join(","),
    findings.map((f) => f.id + ":" + f.reviewStatus).join(","),
  ]);
  const [versions, setVersions] = useState<
    {
      id: string;
      version: number;
      created: string;
      creator: string;
      sha256: string;
    }[]
  >([]);
  useEffect(() => {
    let alive = true;
    api<typeof versions>(`/cases/${selectedCase.id}/reports`)
      .then((x) => {
        if (alive) setVersions(x);
      })
      .catch((e) => {
        if (alive) setError(String(e));
      });
    return () => {
      alive = false;
    };
  }, [selectedCase.id, selectedCase.status]);
  const locked = ["completed", "archived"].includes(selectedCase.status);
  const active = documents.filter((d) => d.processingState !== "rejected");
  const processed =
    active.length > 0 &&
    active.every((d) => d.processingState === "indexed") &&
    jobs
      .filter((j) => j.caseId === selectedCase.id)
      .every((j) => ["completed", "cancelled"].includes(j.status));
  const pending = findings.filter((f) =>
    ["unreviewed", "requires_clarification"].includes(f.reviewStatus),
  ).length;
  const ocrPending = active.filter((d) => d.ocrPages?.length && !d.ocrReview);
  const missing = [
    "admission_note",
    "medication_list",
    "discharge_summary",
  ].filter((t) => !active.some((d) => d.type === t));
  const change = async (action: string) => {
    if (
      !window.confirm(
        action === "finalize"
          ? "Finalize this synthetic case and lock further edits?"
          : "Reopen this case for review?",
      )
    )
      return;
    setBusy(true);
    setError("");
    try {
      await api(`/cases/${selectedCase.id}/${action}`, "POST");
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const download = async (versionId?: string, preview = false) => {
    setBusy(true);
    setError("");
    try {
      const r = await fetch(
        `/api/cases/${selectedCase.id}/${versionId ? `reports/${versionId}` : "report"}`,
      );
      if (!r.ok) {
        const body = await r.json();
        throw Error(body.detail || "Report unavailable");
      }
      const url = URL.createObjectURL(await r.blob());
      if (preview) {
        setPreviewUrl(url);
        return;
      }
      const link = document.createElement("a");
      link.href = url;
      link.download = `${selectedCase.caseCode}-${versionId ? "v" + (versions.find((v) => v.id === versionId)?.version || "") : locked ? "final" : "draft"}.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Audit Reports"
      description="Review readiness, finalize and export synthetic documentation reports."
      action={
        <div className="user-actions">
          <button
            className="df-button"
            disabled={!processed || busy}
            onClick={() => void download(undefined, true)}
          >
            Preview PDF
          </button>
          <button
            className="df-button primary"
            disabled={!processed || busy}
            onClick={() => void download()}
          >
            Export {locked ? "final" : "draft"} PDF
          </button>
        </div>
      }
    >
      <Notice>
        {locked
          ? "Case is read-only. Reopen to amend."
          : "Draft only until explicitly finalized. Clarifications remain open."}
      </Notice>
      {error && (
        <div role="alert" className="auth-error">
          {error}
        </div>
      )}
      <div className="surface-panel padded-panel">
        <h2>
          {selectedCase.caseCode} · {selectedCase.status}
        </h2>
        <p>
          {active.length} active documents · {documents.length - active.length}{" "}
          withdrawn · {pending} unresolved findings
        </p>
        {!processed && <p>Upload documents and resolve processing failures.</p>}
        {pending > 0 && (
          <p>Finalization blocked until all active findings are resolved.</p>
        )}
        {ocrPending.length > 0 && (
          <p>
            Compare {ocrPending.length} OCR document(s) with their original
            scans in Document Library before finalizing.
          </p>
        )}
        {missing.length > 0 && (
          <p>
            Required before finalizing:{" "}
            {missing.map((t) => t.replaceAll("_", " ")).join(", ")}
          </p>
        )}
        {locked ? (
          <button
            className="df-button"
            disabled={busy}
            onClick={() => void change("reopen")}
          >
            Reopen case
          </button>
        ) : (
          <button
            className="df-button primary"
            disabled={
              !processed ||
              pending > 0 ||
              missing.length > 0 ||
              ocrPending.length > 0 ||
              busy
            }
            onClick={() => void change("finalize")}
          >
            Finalize case
          </button>
        )}
      </div>
      <Table
        headers={["Finding", "Status", "Reviewer notes", "Reviewed by"]}
        rows={findings.map((f) => [
          f.title,
          f.reviewStatus.replaceAll("_", " "),
          f.reviewerNotes || "—",
          f.reviewedBy || "—",
        ])}
      />
      <h2>Finalized report history</h2>
      <Table
        headers={["Version", "Created", "Reviewer", "Download"]}
        rows={versions.map((v) => [
          v.version,
          v.created,
          v.creator,
          <div className="user-actions">
            <button
              disabled={busy}
              className="df-button"
              onClick={() => void download(v.id, true)}
            >
              Preview
            </button>
            <button
              disabled={busy}
              className="df-button"
              onClick={() => void download(v.id)}
            >
              Download v{v.version}
            </button>
          </div>,
        ])}
      />
      <Modal
        title="Audit report preview"
        isOpen={!!previewUrl}
        onClose={() => setPreviewUrl("")}
        maxWidth="max-w-5xl"
      >
        {previewUrl && (
          <iframe
            title="Audit report PDF"
            src={previewUrl}
            style={{ width: "100%", height: "65vh", border: 0 }}
          />
        )}
      </Modal>
      <h2>Retired findings</h2>
      <Notice>
        Historical findings are retained when their source is withdrawn. They
        are not active review tasks.
      </Notice>
      <Table
        headers={["Finding", "Previous decision", "Reason"]}
        rows={historical
          .filter((f) => f.retired)
          .map((f) => [
            f.title,
            f.reviewStatus.replaceAll("_", " "),
            f.retiredReason || "—",
          ])}
      />
      <h2>Review history</h2>
      <Table
        headers={["Time", "Reviewer", "Decision", "Comment"]}
        rows={reviewEvents
          .filter((e) => e.caseId === selectedCase.id)
          .map((e) => [e.timestamp, e.userName, e.newStatus, e.comment])}
      />
    </Page>
  );
}
