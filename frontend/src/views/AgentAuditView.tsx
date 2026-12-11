import { useEffect, useState } from "react";
import {
  Brain,
  FileText,
  ShieldCheck,
  RefreshCw,
  ArrowRight,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { SourceSpan } from "../types";
import { Page } from "./PortalViews";
import { Modal } from "../components/ui/Modal";
import { DocumentViewer } from "../components/clinical/DocumentViewer";
import "../styles/intelligence.css";
import "../styles/agent-audit.css";
type Stage = {
  id: string;
  name: string;
  method: string;
  status: "completed" | "warning";
  detail: string;
  elapsedMs: number;
};
type Item = {
  id: string;
  title: string;
  category: string;
  priority: string;
  reviewStatus: string;
  evidenceValid: boolean;
  sources: SourceSpan[];
};
type Result = {
  runId: string;
  createdAt: string;
  reviewer: string;
  method: string;
  query: string;
  stages: Stage[];
  activeDocuments: number;
  sourceSpans: number;
  computedFindings: number;
  registryFindings: number;
  unresolved: number;
  items: Item[];
  truncated: boolean;
  retrieval: {
    answer: string;
    modelName: string;
    retrievalMode: string;
    isAbstention: boolean;
  };
  retrievalSources: SourceSpan[];
  blockers: string[];
  elapsedMs: number;
  notice: string;
};
type Snapshot = { latest: Result | null; stale?: boolean };
export function AgentAuditView() {
  const {
    selectedCaseId,
    selectedCase,
    documents,
    findings,
    setActiveDocType,
    setActiveSpanHighlight,
    setCurrentNavTab,
  } = useApp();
  const [data, setData] = useState<Snapshot | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [question, setQuestion] = useState("Patient drug allergies");
  const [preview, setPreview] = useState(false);
  const [reload, setReload] = useState(0);
  const signature = JSON.stringify([
    documents.map((d) => [
      d.id,
      d.processingState,
      d.version,
      d.ocrReview?.reviewedAt,
    ]),
    findings.map((f) => [f.id, f.reviewStatus]),
  ]);
  const [snapshotSignature, setSnapshotSignature] = useState("");
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError("");
    api<Snapshot>("/cases/" + selectedCaseId + "/agent-audit")
      .then((x) => {
        if (alive) {
          setData(x);
          setSnapshotSignature(signature);
        }
      })
      .catch((e) => {
        if (alive) setError(String(e));
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [selectedCaseId, signature, reload]);
  const run = async () => {
    if (busy || !question.trim()) return;
    setBusy(true);
    setError("");
    try {
      const x = await api<Snapshot>(
        "/cases/" + selectedCaseId + "/agent-audit/run",
        "POST",
        { query: question.trim() },
      );
      setData(x);
      setSnapshotSignature(signature);
      setReload((n) => n + 1);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const source = (s: SourceSpan) => (
    <button
      key={s.id}
      className="intel-source"
      onClick={() => {
        setActiveDocType(s.documentId);
        setActiveSpanHighlight(s);
        setPreview(true);
      }}
    >
      <FileText size={14} />
      {s.documentTitle} · p.{s.page}
    </button>
  );
  const r = data?.latest;
  const stale = data?.stale || snapshotSignature !== signature;
  return (
    <Page
      title="Multi-Agent Audit"
      description="Six sequential agents assist with evidence collection and documentation review. No autonomous clinical decisions."
      action={
        <button
          className="df-button"
          disabled={busy || loading}
          onClick={() => setReload((n) => n + 1)}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      }
    >
      <div className="intel-banner">
        <ShieldCheck size={23} />
        <div>
          <strong>
            {selectedCase.caseCode} · Local synthetic evidence only
          </strong>
          <p>
            Agents do not approve findings, alter documents or finalize reports.
            Priorities are review ordering, not clinical severity.
          </p>
        </div>
      </div>
      <section className="surface-panel agent-control">
        <div>
          <h2>Run evidence audit</h2>
          <p>
            One local LLM retrieval call, followed by rule-based verification
            and a reviewer handoff.
          </p>
        </div>
        <label htmlFor="agent-query">
          Evidence question for retrieval agent
        </label>
        <div className="agent-input">
          <input
            id="agent-query"
            maxLength={300}
            value={question}
            disabled={busy}
            onChange={(e) => setQuestion(e.target.value)}
          />
          <button
            className="df-button primary"
            disabled={
              busy ||
              loading ||
              !question.trim() ||
              !documents.some((d) => d.processingState === "indexed")
            }
            onClick={() => void run()}
          >
            <Brain size={17} />
            {busy ? "Agents running…" : "Run six agents"}
          </button>
        </div>
        {busy && (
          <p role="status">
            Processing sequentially on this local server. Keep this page open
            for the result; no estimated progress is shown.
          </p>
        )}
      </section>
      {loading && <p role="status">Loading saved audit snapshot…</p>}
      {error && (
        <p className="auth-error" role="alert">
          {error}
        </p>
      )}
      {r && (
        <>
          <div className="agent-snapshot">
            <span>
              {new Date(r.createdAt).toLocaleString()} · {r.reviewer} ·{" "}
              {(r.elapsedMs / 1000).toFixed(2)} s
            </span>
            {stale && (
              <strong role="alert">
                Historical snapshot — evidence or review status changed. Rerun
                before use.
              </strong>
            )}
          </div>
          <div className="intel-metrics">
            {[
              ["Active documents", r.activeDocuments],
              ["Rule candidates", r.computedFindings],
              ["Unresolved registry findings", r.unresolved],
            ].map(([label, v]) => (
              <div className="surface-panel" key={label}>
                <small>{label}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="agent-stages">
            {r.stages.map((s, i) => (
              <article className="surface-panel agent-stage" key={s.id}>
                <div className="agent-stage-head">
                  <span className="agent-number">{i + 1}</span>
                  <h3>{s.name}</h3>
                  <span className={"agent-status " + s.status}>
                    {s.status === "warning" ? "Attention" : "Completed"}
                  </span>
                </div>
                <small>{s.method}</small>
                <p>{s.detail}</p>
                <small>{s.elapsedMs} ms</small>
              </article>
            ))}
          </div>
          <section className="surface-panel agent-section">
            <h2>Retrieved evidence</h2>
            <p className="agent-muted">
              {r.query} · {r.retrieval.modelName} · {r.retrieval.retrievalMode}
            </p>
            <p className="agent-answer">{r.retrieval.answer}</p>
            <div className="intel-sources">
              {r.retrievalSources.map(source)}
            </div>
          </section>
          <section className="surface-panel agent-section">
            <h2>Review queue</h2>
            <p>
              Rule-generated candidates; review decisions remain in Audit
              Workspace.
            </p>
            {r.truncated && (
              <p role="status">Only the first 100 candidates are displayed.</p>
            )}
            {!r.items.length && (
              <p>
                No rule candidates in this snapshot. This does not establish
                clinical safety.
              </p>
            )}
            {r.items.map((f) => (
              <article className="agent-finding" key={f.id}>
                <div>
                  <strong>{f.title}</strong>{" "}
                  <span className="agent-muted">
                    ·{" "}
                    {f.priority === "attention" ? "Attention first" : "Routine"}{" "}
                    · {f.reviewStatus.replaceAll("_", " ")}
                  </span>
                </div>
                {!f.evidenceValid && (
                  <p role="alert">Evidence verification requires attention.</p>
                )}
                {f.sources.map((s) => (
                  <div key={s.id}>
                    <p>{s.sourceText}</p>
                    {source(s)}
                  </div>
                ))}
              </article>
            ))}
          </section>
          <section className="surface-panel agent-section">
            <h2>Reviewer handoff</h2>
            {r.blockers.length ? (
              <ul>
                {r.blockers.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            ) : (
              <p>
                No additional attention items identified by this bounded run.
                Human review is still required.
              </p>
            )}
            <p className="agent-muted">{r.notice}</p>
            <button
              className="df-button primary"
              onClick={() => setCurrentNavTab("review")}
            >
              Open Audit Workspace <ArrowRight size={15} />
            </button>
          </section>
        </>
      )}
      {!r && !loading && !busy && (
        <div className="surface-panel empty-panel">
          No saved agent audit yet. Run the agents to inspect the selected case.
        </div>
      )}
      <Modal
        title="Source evidence"
        isOpen={preview}
        onClose={() => setPreview(false)}
        maxWidth="max-w-5xl"
      >
        <DocumentViewer />
      </Modal>
    </Page>
  );
}
