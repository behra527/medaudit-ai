import { requestId as newRequestId } from "../lib/requestId";
import { useEffect, useState } from "react";
import {
  FileText,
  RefreshCw,
  ShieldCheck,
  Plus,
  Save,
  Trash2,
  Network,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { SourceSpan } from "../types";
import { Page } from "./PortalViews";
import { Modal } from "../components/ui/Modal";
import { DocumentViewer } from "../components/clinical/DocumentViewer";
import "../styles/intelligence.css";
import "../styles/knowledge-rules.css";
const categories = [
  "admission_note",
  "medication_list",
  "discharge_summary",
] as const;
const sections = [
  "Medication",
  "Allergy",
  "Follow-up",
  "Diagnosis",
  "Laboratory",
  "Vital signs",
] as const;
type Category = (typeof categories)[number];
type Section = (typeof sections)[number];
type Rule = {
  id: string;
  title: string;
  category: Category;
  kind: "required_document" | "required_section" | "required_phrase";
  section: Section | null;
  phrase: string | null;
  enabled: boolean;
  priority: "attention" | "routine";
};
type Config = { revision: number; rules: Rule[] };
type Node = {
  id: string;
  kind: "document" | "statement";
  label: string;
  category?: string;
  documentId?: string;
  version?: number;
  ocrPending?: boolean;
  sources?: SourceSpan[];
};
type Graph = {
  nodes: Node[];
  edges: { source: string; target: string; relation: string }[];
  activeDocuments: number;
  statementCount: number;
  truncated: boolean;
  notice: string;
};
type Check = {
  ruleId: string;
  title: string;
  priority: string;
  status: "matched" | "attention" | "not_applicable";
  documentId: string | null;
  documentTitle: string | null;
  sources: SourceSpan[];
  detail: string;
};
type Checks = {
  ruleRevision: number;
  results: Check[];
  counts: Record<Check["status"], number>;
  notice: string;
};
export function KnowledgeRulesView({ mode }: { mode: "graph" | "checks" }) {
  const {
    selectedCaseId,
    selectedCase,
    documents,
    setActiveDocType,
    setActiveSpanHighlight,
  } = useApp();
  const [graph, setGraph] = useState<Graph | null>(null);
  const [checks, setChecks] = useState<Checks | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [filter, setFilter] = useState("");
  const [category, setCategory] = useState("");
  const [selected, setSelected] = useState("");
  const [preview, setPreview] = useState(false);
  const revision = JSON.stringify(
    documents.map((d) => [
      d.id,
      d.version,
      d.processingState,
      d.ocrReview?.reviewedAt,
    ]),
  );
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError("");
    setGraph(null);
    setChecks(null);
    (mode === "graph"
      ? api<Graph>("/cases/" + selectedCaseId + "/knowledge-graph").then(
          (x) => {
            if (live) setGraph(x);
          },
        )
      : api<Checks>("/cases/" + selectedCaseId + "/rule-checks").then((x) => {
          if (live) setChecks(x);
        })
    )
      .catch((e) => {
        if (live) setError(String(e));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [mode, selectedCaseId, revision, reload]);
  const open = (id: string, s?: SourceSpan) => {
    setActiveDocType(id);
    setActiveSpanHighlight(s || null);
    setPreview(true);
  };
  const source = (s: SourceSpan) => (
    <button
      className="intel-source"
      key={s.id}
      onClick={() => open(s.documentId, s)}
    >
      <FileText size={14} />
      {s.documentTitle} · p.{s.page}
    </button>
  );
  const statements = graph?.nodes.filter((n) => n.kind === "statement") || [];
  const filtered = statements.filter(
    (n) =>
      (!category || n.category === category) &&
      n.label.toLowerCase().includes(filter.toLowerCase()),
  );
  const node = filtered.find((n) => n.id === selected) || filtered[0];
  const linked =
    graph?.nodes.filter((n) =>
      graph.edges.some((e) => e.target === node?.id && e.source === n.id),
    ) || [];
  return (
    <Page
      title={
        mode === "graph"
          ? "Medical Knowledge Graph"
          : "Documentation Rule Checks"
      }
      description={
        mode === "graph"
          ? "Explore recorded statements and their original document relationships."
          : "Review supplemental configurable checks against active source documents."
      }
      action={
        <button
          className="df-button"
          disabled={loading}
          onClick={() => setReload((n) => n + 1)}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      }
    >
      <div className="intel-banner">
        <ShieldCheck size={22} />
        <div>
          <strong>{selectedCase.caseCode} · Synthetic evidence only</strong>
          <p>{graph?.notice || checks?.notice || "Human review required."}</p>
        </div>
      </div>
      {loading && <p role="status">Loading active evidence…</p>}
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      {graph && (
        <>
          <div className="intel-metrics">
            {[
              ["Active documents", graph.activeDocuments],
              ["Recorded statements", graph.statementCount],
              ["Source relationships", graph.edges.length],
            ].map(([k, v]) => (
              <div className="surface-panel" key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="intel-tools">
            <input
              aria-label="Search statements"
              placeholder="Search statements…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select
              aria-label="Statement category"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All categories</option>
              {Array.from(new Set(statements.map((n) => n.category || ""))).map(
                (c) => (
                  <option key={c}>{c}</option>
                ),
              )}
            </select>
          </div>
          {graph.truncated && (
            <p role="status">
              Bounded graph; not all statements are displayed. Consult source
              documents.
            </p>
          )}
          <div className="kg-grid">
            <section className="surface-panel kg-list">
              <h2>Recorded statements</h2>
              {filtered.map((n) => (
                <button
                  key={n.id}
                  className={"kg-node " + (n.id === node?.id ? "selected" : "")}
                  onClick={() => setSelected(n.id)}
                  aria-pressed={n.id === node?.id}
                >
                  <small>{n.category}</small>
                  <span>{n.label}</span>
                </button>
              ))}
              {!filtered.length && <p>No matching recorded statements.</p>}
            </section>
            <section className="surface-panel kg-detail">
              <h2>
                <Network size={20} /> Source relationship graph
              </h2>
              {node ? (
                <>
                  <div className="kg-root">
                    <small>Case</small>
                    <strong>{selectedCase.caseCode}</strong>
                  </div>
                  <div className="kg-connector" />
                  <div className="kg-root statement">
                    <small>{node.category} · recorded statement</small>
                    <strong>{node.label}</strong>
                  </div>
                  <div className="kg-connector" />
                  <p className="kg-relation">
                    Documented in {linked.length} active source(s)
                  </p>
                  <div className="kg-branches">
                    {linked.map((d) => (
                      <button
                        key={d.id}
                        className="kg-doc"
                        onClick={() => open(d.documentId!)}
                      >
                        <FileText size={19} />
                        <span>{d.label}</span>
                        <small>
                          v{d.version}
                          {d.ocrPending ? " · OCR review pending" : ""}
                        </small>
                      </button>
                    ))}
                  </div>
                  <h3>Exact evidence</h3>
                  {node.sources?.map((s) => (
                    <div className="kg-quote" key={s.id}>
                      <p>{s.sourceText}</p>
                      {source(s)}
                    </div>
                  ))}
                </>
              ) : (
                <p>
                  Select a recorded statement to see its source relationships.
                </p>
              )}
            </section>
          </div>
        </>
      )}
      {checks && (
        <>
          <div className="intel-metrics">
            {[
              ["Matched", checks.counts.matched],
              ["Needs attention", checks.counts.attention],
              ["Not applicable", checks.counts.not_applicable],
            ].map(([k, v]) => (
              <div className="surface-panel" key={k}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="intel-tools">
            <input
              aria-label="Filter checks"
              placeholder="Filter rule results…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <select
              aria-label="Check status"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="">All statuses</option>
              <option value="attention">Needs attention</option>
              <option value="matched">Matched</option>
              <option value="not_applicable">Not applicable</option>
            </select>
            <small>Configuration revision {checks.ruleRevision}</small>
          </div>
          {checks.results
            .filter(
              (c) =>
                (!category || c.status === category) &&
                (c.title + " " + (c.documentTitle || ""))
                  .toLowerCase()
                  .includes(filter.toLowerCase()),
            )
            .map((c) => (
              <article
                className="surface-panel kg-check"
                key={c.ruleId + ":" + c.documentId}
              >
                <div className="kg-check-head">
                  <strong>{c.title}</strong>
                  <span className={"kg-state " + c.status}>
                    {c.status.replaceAll("_", " ")}
                  </span>
                </div>
                <small>
                  {c.priority === "attention" ? "Attention-first" : "Routine"} ·{" "}
                  {c.documentTitle || "No active document"}
                </small>
                <p>{c.detail}</p>
                <div className="intel-sources">
                  {c.sources.map(source)}
                  {c.documentId && (
                    <button
                      className="intel-source"
                      onClick={() => open(c.documentId!)}
                    >
                      Open original document
                    </button>
                  )}
                </div>
              </article>
            ))}
          {!checks.results.length && <p>No enabled rules.</p>}
        </>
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
export function AuditRulesAdmin() {
  const [config, setConfig] = useState<Config | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = async () => {
    setBusy(true);
    setError("");
    try {
      setConfig(await api<Config>("/admin/audit-rules"));
      setDirty(false);
      setNotice("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const edit = (i: number, change: Partial<Rule>) => {
    setConfig((c) =>
      c
        ? {
            ...c,
            rules: c.rules.map((r, n) => (n === i ? { ...r, ...change } : r)),
          }
        : c,
    );
    setDirty(true);
    setNotice("");
  };
  const save = async () => {
    if (!config) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      setConfig(await api<Config>("/admin/audit-rules", "PUT", config));
      setDirty(false);
      setNotice("Rule configuration saved and audited.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Page
      title="Audit Rules Engine"
      description="Configure supplemental documentation checks without changing built-in clinical discrepancy rules."
      action={
        <button
          className="df-button"
          disabled={busy}
          onClick={() => {
            if (!dirty || window.confirm("Discard unsaved rule changes?"))
              void load();
          }}
        >
          <RefreshCw size={15} /> Reload
        </button>
      }
    >
      <div className="intel-banner">
        <ShieldCheck size={22} />
        <div>
          <strong>Declarative rules · No executable code</strong>
          <p>
            Checks inspect exact extracted text. They do not prescribe
            treatment, change findings or override finalization safeguards.
          </p>
        </div>
      </div>
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {config && (
        <>
          <div className="surface-panel kg-admin-tools">
            <span>
              Revision {config.revision} · {config.rules.length}/30 rules{" "}
              {dirty ? "· Unsaved changes" : ""}
            </span>
            <button
              className="df-button"
              disabled={busy || config.rules.length >= 30}
              onClick={() => {
                setConfig((c) =>
                  c
                    ? {
                        ...c,
                        rules: [
                          ...c.rules,
                          {
                            id: "rule-" + newRequestId().slice(0, 8),
                            title: "New documentation check",
                            category: "discharge_summary",
                            kind: "required_document",
                            section: null,
                            phrase: null,
                            enabled: true,
                            priority: "routine",
                          },
                        ],
                      }
                    : c,
                );
                setDirty(true);
              }}
            >
              <Plus size={15} /> Add rule
            </button>
            <button
              className="df-button primary"
              disabled={busy || !dirty}
              onClick={() => void save()}
            >
              <Save size={15} /> Save rules
            </button>
          </div>
          {config.rules.map((r, i) => (
            <section className="surface-panel kg-rule" key={i}>
              <div className="kg-check-head">
                <strong>Rule {i + 1}</strong>
                <button
                  className="df-button"
                  disabled={busy}
                  onClick={() => {
                    setConfig((c) =>
                      c
                        ? { ...c, rules: c.rules.filter((_, n) => n !== i) }
                        : c,
                    );
                    setDirty(true);
                  }}
                >
                  <Trash2 size={15} /> Remove
                </button>
              </div>
              <fieldset disabled={busy} className="kg-form">
                <label>
                  Rule ID
                  <input
                    maxLength={50}
                    value={r.id}
                    onChange={(e) => edit(i, { id: e.target.value })}
                  />
                </label>
                <label>
                  Title
                  <input
                    maxLength={100}
                    value={r.title}
                    onChange={(e) => edit(i, { title: e.target.value })}
                  />
                </label>
                <label>
                  Document category
                  <select
                    value={r.category}
                    onChange={(e) =>
                      edit(i, { category: e.target.value as Category })
                    }
                  >
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Check type
                  <select
                    value={r.kind}
                    onChange={(e) => {
                      const kind = e.target.value as Rule["kind"];
                      edit(i, {
                        kind,
                        section:
                          kind === "required_section" ? "Medication" : null,
                        phrase: kind === "required_phrase" ? "" : null,
                      });
                    }}
                  >
                    <option value="required_document">Required document</option>
                    <option value="required_section">Required section</option>
                    <option value="required_phrase">
                      Required literal phrase
                    </option>
                  </select>
                </label>
                {r.kind === "required_section" && (
                  <label>
                    Section
                    <select
                      value={r.section || "Medication"}
                      onChange={(e) =>
                        edit(i, { section: e.target.value as Section })
                      }
                    >
                      {sections.map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </label>
                )}
                {r.kind === "required_phrase" && (
                  <label>
                    Literal text (case insensitive)
                    <input
                      value={r.phrase || ""}
                      maxLength={150}
                      onChange={(e) => edit(i, { phrase: e.target.value })}
                    />
                  </label>
                )}
                <label>
                  Review priority
                  <select
                    value={r.priority}
                    onChange={(e) =>
                      edit(i, { priority: e.target.value as Rule["priority"] })
                    }
                  >
                    <option value="routine">Routine</option>
                    <option value="attention">Attention first</option>
                  </select>
                </label>
                <label className="kg-enabled">
                  <input
                    type="checkbox"
                    checked={r.enabled}
                    onChange={(e) => edit(i, { enabled: e.target.checked })}
                  />{" "}
                  Enabled
                </label>
              </fieldset>
            </section>
          ))}
        </>
      )}
    </Page>
  );
}
