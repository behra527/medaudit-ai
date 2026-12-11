import React, { useState } from "react";
import { useApp } from "../context/AppContext";
import { DocumentViewer } from "../components/clinical/DocumentViewer";
import { GroundedQAPanel } from "../components/clinical/GroundedQAPanel";
import { ReviewDecisionModal } from "../components/clinical/ReviewDecisionModal";
import type { Finding, SourceSpan } from "../types";
import { filterFindings } from "../lib/review-utils.mjs";
import { SeverityBadge, ReviewStatusBadge } from "../components/ui/Badge";
import {
  Search,
  FileText,
  GitCompare,
  MessageSquare,
  ArrowUpRight,
  ArrowRight,
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
} from "lucide-react";

type Mode = "matrix" | "split_chart" | "qa";
export const CaseReviewWorkspaceView: React.FC<{
  initialMode?: Mode;
  screenTitle?: string;
}> = ({ initialMode, screenTitle = "Clinical Audit Workspace" }) => {
  const {
    documents,
    findings,
    selectedCase,
    selectedFindingId,
    setSelectedFindingId,
    setActiveDocType,
    setActiveSpanHighlight,
    reviewEvents,
    jobs,
    retryJob,
    setCurrentNavTab,
    activeSpanHighlight,
  } = useApp();
  const [railSize, setRailSize] = useState(19);
  const [inspectorSize, setInspectorSize] = useState(29);
  const [focusPane, setFocusPane] = useState<"all" | "document" | "finding">(
    "all",
  );
  const [mode, setMode] = useState<Mode>(initialMode || "split_chart");
  const [filter, setFilter] = useState<"all" | "unreviewed" | "resolved">(
    "all",
  );
  const [query, setQuery] = useState("");
  const [reviewModalFinding, setReviewModalFinding] = useState<Finding | null>(
    null,
  );
  const selected =
    findings.find((f) => f.id === selectedFindingId) || findings[0];
  const pending = findings.filter((f) =>
    ["unreviewed", "requires_clarification"].includes(f.reviewStatus),
  ).length;
  const reviewed = findings.filter(
    (f) => f.reviewStatus !== "unreviewed",
  ).length;
  const resolved = findings.length - pending;
  const filtered = filterFindings(findings, filter, query);
  const openEvidence = (finding: Finding, span: SourceSpan) => {
    setSelectedFindingId(finding.id);
    setActiveDocType(span.documentId);
    setActiveSpanHighlight(span);
    setMode("split_chart");
    if (window.matchMedia("(max-width:1000px)").matches)
      setFocusPane("document");
  };
  const modes = [
    { id: "matrix", label: "Findings", icon: GitCompare },
    { id: "split_chart", label: "Documents", icon: FileText },
    { id: "qa", label: "Evidence Q&A", icon: MessageSquare },
  ] as const;
  const filters = [
    { id: "all", label: "All", count: findings.length },
    { id: "unreviewed", label: "Unresolved", count: pending },
    { id: "resolved", label: "Resolved", count: resolved },
  ] as const;
  return (
    <div className="review-page">
      <div className="page-heading">
        <div>
          <button
            className="back-link"
            onClick={() => setCurrentNavTab("cases")}
          >
            <ChevronLeft size={15} /> Patient cases
          </button>
          <h1>{screenTitle}</h1>
          <p>Compare source documents and record a human review decision.</p>
        </div>
        <button
          className="df-button"
          onClick={() => setCurrentNavTab("reports")}
        >
          Audit report
        </button>
        <button
          className="df-button primary"
          disabled={["archived", "completed"].includes(selectedCase.status)}
          onClick={() => setCurrentNavTab("upload")}
        >
          Upload documents
        </button>
      </div>
      <section className="patient-summary" aria-label="Case summary">
        <div className="patient-main">
          <div className="patient-icon">
            <FileText size={23} />
          </div>
          <div>
            <div className="eyebrow">{selectedCase.caseCode}</div>
            <h2>{selectedCase.patientPseudonym.replace(" (Synthetic)", "")}</h2>
            <p>{selectedCase.primaryDiagnosis}</p>
            <div className="patient-meta">
              <span>
                {selectedCase.age ? `${selectedCase.age} years · ` : ""}
                {selectedCase.gender}
              </span>
              <span>Admission {selectedCase.admissionDate}</span>
              <span>Discharge {selectedCase.dischargeDate}</span>
            </div>
          </div>
        </div>
        <div className="patient-progress">
          <div className="progress-label">
            <strong>Review progress</strong>
            <span>
              {reviewed} of {findings.length}
            </span>
          </div>
          <progress value={reviewed} max={Math.max(1, findings.length)} />
          <div className="progress-caption">
            {pending
              ? `${pending} findings remain unresolved`
              : "No unresolved findings"}
          </div>
        </div>
      </section>
      {jobs
        .filter((j) => j.caseId === selectedCase.id && j.status === "failed")
        .map((j) => (
          <div className="notice-panel" key={j.id}>
            <div>
              <strong>{j.taskName}</strong>
              <p>{j.errorMessage || "Processing failed"}</p>
            </div>
            <button
              className="df-button"
              disabled={["archived", "completed"].includes(selectedCase.status)}
              onClick={() => retryJob(j.id)}
            >
              Retry processing
            </button>
          </div>
        ))}
      <nav className="workspace-tabs" aria-label="Review workspace views">
        {modes.map((m) => (
          <button
            key={m.id}
            className={mode === m.id ? "selected" : ""}
            aria-current={mode === m.id ? "page" : undefined}
            onClick={() => setMode(m.id)}
          >
            <m.icon size={18} />
            {m.label}
          </button>
        ))}
      </nav>
      {mode === "matrix" && (
        <section className="findings-section" aria-label="Discrepancy findings">
          <div className="findings-toolbar">
            <div>
              <h2>
                Discrepancy findings{" "}
                <span className="subcount">{findings.length}</span>
              </h2>
              <p>
                Potential documentation differences, not confirmed clinical
                errors.
              </p>
            </div>
            <div className="filter-tools">
              <label className="search-control">
                <Search size={18} />
                <input
                  aria-label="Search findings"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search medication or rule"
                />
              </label>
              <div className="filter-group" aria-label="Filter review status">
                {filters.map((f) => (
                  <button
                    key={f.id}
                    aria-pressed={filter === f.id}
                    onClick={() => setFilter(f.id)}
                  >
                    {f.label} <span>{f.count}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="findings-list">
            {filtered.length === 0 && (
              <div className="empty-panel">
                <Search size={27} />
                <h3>No matching findings</h3>
                <p>Try another search or reset the filters.</p>
                <button
                  className="df-button"
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                >
                  Clear filters
                </button>
              </div>
            )}
            {filtered.map((f) => (
              <article
                className={`finding-card severity-${f.severity}`}
                key={f.id}
              >
                <div className="finding-top">
                  <div>
                    <div className="finding-labels">
                      <SeverityBadge severity={f.severity} />
                      <span className="rule-label">{f.ruleId}</span>
                    </div>
                    <h3>{f.title}</h3>
                    <p>{f.description}</p>
                  </div>
                  <div className="finding-status">
                    <ReviewStatusBadge status={f.reviewStatus} />
                    <small>Rule-based finding · unverified</small>
                  </div>
                </div>
                <div className="evidence-grid">
                  {[
                    {
                      label: f.admissionEvidence.documentType.replaceAll(
                        "_",
                        " ",
                      ),
                      span: f.admissionEvidence,
                    },
                    {
                      label: f.dischargeEvidence.documentType.replaceAll(
                        "_",
                        " ",
                      ),
                      span: f.dischargeEvidence,
                    },
                  ].map((e) => (
                    <div className="evidence-panel" key={e.span.id + e.label}>
                      <div className="evidence-heading">
                        <span>
                          <FileText size={16} />
                          {e.label}
                        </span>
                        <button
                          className="text-action"
                          onClick={() => openEvidence(f, e.span)}
                          aria-label={`Open ${e.label} evidence for ${f.title}`}
                        >
                          Page {e.span.page}
                          <ArrowUpRight size={15} />
                        </button>
                      </div>
                      <blockquote>{e.span.sourceText}</blockquote>
                      <small>{e.span.section}</small>
                    </div>
                  ))}
                </div>
                <div className="clinical-note">
                  <AlertCircle size={18} />
                  <div>
                    <strong>Review consideration</strong>
                    <p>{f.clinicalImpact}</p>
                  </div>
                </div>
                <footer className="finding-footer">
                  <div>
                    {f.reviewerNotes ? (
                      <>
                        <strong>Reviewer note</strong>
                        <p>{f.reviewerNotes}</p>
                      </>
                    ) : (
                      <>
                        <strong>Awaiting human review</strong>
                        <p>
                          Check both source passages before recording a
                          decision.
                        </p>
                      </>
                    )}
                  </div>
                  <button
                    className={`df-button ${f.reviewStatus === "unreviewed" ? "primary" : ""}`}
                    disabled={["archived", "completed"].includes(
                      selectedCase.status,
                    )}
                    onClick={() => setReviewModalFinding(f)}
                  >
                    {f.reviewStatus === "unreviewed"
                      ? "Record decision"
                      : "Edit decision"}
                    <ArrowRight size={16} />
                  </button>
                </footer>
              </article>
            ))}
          </div>
        </section>
      )}
      {mode === "split_chart" && (
        <>
          <div className="workspace-layout-tools">
            <div className="resize-control">
              <label>
                Document list{" "}
                <input
                  aria-label="Document list width"
                  type="range"
                  min={16}
                  max={24}
                  value={railSize}
                  onChange={(e) => setRailSize(Number(e.target.value))}
                />
              </label>
              <label>
                Review panel{" "}
                <input
                  aria-label="Review panel width"
                  type="range"
                  min={25}
                  max={35}
                  value={inspectorSize}
                  onChange={(e) => setInspectorSize(Number(e.target.value))}
                />
              </label>
              <button
                className="text-action"
                onClick={() => {
                  setRailSize(19);
                  setInspectorSize(29);
                }}
              >
                Reset layout
              </button>
            </div>
            <div
              className="view-switch workspace-focus"
              aria-label="Focus review workspace"
            >
              {(["all", "document", "finding"] as const).map((p) => (
                <button
                  key={p}
                  aria-pressed={focusPane === p}
                  onClick={() => setFocusPane(p)}
                >
                  {p === "all"
                    ? "All panels"
                    : p === "document"
                      ? "Document"
                      : "Finding"}
                </button>
              ))}
            </div>
          </div>
          <section
            className={"document-layout audit-three focus-" + focusPane}
            style={
              {
                "--rail-size": `${railSize}%`,
                "--inspector-size": `${inspectorSize}%`,
              } as React.CSSProperties
            }
          >
            <aside className="surface-panel audit-rail">
              <h2>
                Case documents{" "}
                <span className="subcount">{documents.length}</span>
              </h2>
              {documents.map((d) => (
                <button
                  className="rail-item"
                  key={d.id}
                  onClick={() => {
                    setActiveDocType(d.id);
                    setActiveSpanHighlight(null);
                    if (window.matchMedia("(max-width:1000px)").matches)
                      setFocusPane("document");
                  }}
                >
                  <FileText size={16} />
                  <span>
                    {d.title}
                    <small>
                      {d.supersededByDocumentId
                        ? "Superseded"
                        : d.processingState.replaceAll("_", " ")}{" "}
                      · v{d.version || 1}
                    </small>
                  </span>
                </button>
              ))}
              <h2>Findings</h2>
              {findings.map((f) => (
                <button
                  className={
                    "rail-item " + (selected?.id === f.id ? "selected" : "")
                  }
                  key={f.id}
                  onClick={() => openEvidence(f, f.admissionEvidence)}
                >
                  {f.title}
                </button>
              ))}
            </aside>
            <div className="document-pane">
              <DocumentViewer />
            </div>
            <aside className="finding-inspector">
              <h2>Finding details</h2>
              {selected ? (
                <>
                  <SeverityBadge severity={selected.severity} />
                  <h3>{selected.title}</h3>
                  <p>{selected.description}</p>
                  <ReviewStatusBadge status={selected.reviewStatus} />
                  {[selected.admissionEvidence, selected.dischargeEvidence].map(
                    (span) => (
                      <div className="evidence-panel" key={span.id}>
                        <blockquote>{span.sourceText}</blockquote>
                        <button
                          className="text-action"
                          onClick={() => openEvidence(selected, span)}
                        >
                          {span.documentTitle} · page {span.page}
                        </button>
                      </div>
                    ),
                  )}
                  <button
                    disabled={["archived", "completed"].includes(
                      selectedCase.status,
                    )}
                    className="df-button primary"
                    onClick={() => setReviewModalFinding(selected)}
                  >
                    <CheckCircle2 size={17} />
                    Record review decision
                  </button>
                  <h3>Review history</h3>
                  <p>
                    Click either source reference above to highlight its exact
                    extracted passage.
                  </p>
                  {reviewEvents
                    .filter(
                      (e) =>
                        e.findingId === selected.id &&
                        e.caseId === selectedCase.id,
                    )
                    .map((e) => (
                      <div className="history-note" key={e.id}>
                        <strong>{e.userName}</strong>
                        <small>
                          {new Date(e.timestamp).toLocaleString()} ·{" "}
                          {e.newStatus.replaceAll("_", " ")}
                        </small>
                        <p>{e.comment}</p>
                      </div>
                    ))}
                </>
              ) : (
                <p>No finding selected.</p>
              )}
            </aside>
          </section>
        </>
      )}
      {mode === "qa" && (
        <div className="qa-pane">
          <GroundedQAPanel />
        </div>
      )}
      {reviewModalFinding && (
        <ReviewDecisionModal
          key={reviewModalFinding.id}
          finding={reviewModalFinding}
          isOpen={true}
          onClose={() => setReviewModalFinding(null)}
        />
      )}
    </div>
  );
};
