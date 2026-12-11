import { useState, useEffect } from "react";
import { api } from "../lib/api";
import { useServer } from "../lib/useServer";
import { Table, Notice } from "./PortalViews";
import { useApp } from "../context/AppContext";
type AuditRow = {
  id: string;
  timestamp: string;
  userName: string;
  action: string;
  caseId: string | null;
  caseCode?: string | null;
  details: Record<string, unknown>;
};
type AuditPage = {
  items: AuditRow[];
  total: number;
  page: number;
  size: number;
  actions: string[];
};
const actionLabel = (v: string) =>
  v.replaceAll("_", " ").replace(/\b\w/g, (c) => c.toUpperCase());
const dateLabel = (v: string) => new Date(v).toLocaleString();
export function AuditExplorer() {
  const [draft, setDraft] = useState({
    actor: "",
    action: "",
    start: "",
    end: "",
  });
  const [filters, setFilters] = useState(draft);
  const [page, setPage] = useState(1);
  const [size, setSize] = useState(25);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const query = new URLSearchParams(filters).toString();
  const { data, error, loading, refresh } = useServer<AuditPage>(
    "/admin/audit/events?" + query + "&page=" + page + "&size=" + size,
  );
  async function download() {
    setBusy(true);
    setMessage("");
    try {
      const r = await fetch("/api/admin/audit/export?" + query, {
        credentials: "same-origin",
      });
      if (!r.ok) {
        if (r.status === 401)
          window.dispatchEvent(new Event("session-expired"));
        throw Error((await r.json()).detail || "Export failed");
      }
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = "medaudit-audit.csv";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="surface-panel padded-panel">
      <h2>Audit event explorer</h2>
      <p>
        Server-side filtering and pagination. Export contains metadata, not
        original clinical content.
      </p>
      <form
        className="sky-form audit-filters"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setFilters({ ...draft });
        }}
      >
        <label>
          Actor
          <input
            value={draft.actor}
            onChange={(e) => setDraft({ ...draft, actor: e.target.value })}
          />
        </label>
        <label>
          Action
          <select
            value={draft.action}
            onChange={(e) => setDraft({ ...draft, action: e.target.value })}
          >
            <option value="">All actions</option>
            {(data?.actions || []).map((x) => (
              <option key={x} value={x}>
                {actionLabel(x)}
              </option>
            ))}
          </select>
        </label>
        <label>
          From (UTC)
          <input
            type="date"
            value={draft.start}
            onChange={(e) => setDraft({ ...draft, start: e.target.value })}
          />
        </label>
        <label>
          Through (UTC)
          <input
            type="date"
            value={draft.end}
            onChange={(e) => setDraft({ ...draft, end: e.target.value })}
          />
        </label>
        <button className="df-button primary">Apply filters</button>
      </form>
      <div className="sky-toolbar">
        <button className="df-button" onClick={() => void refresh()}>
          Refresh
        </button>
        <button
          className="df-button"
          disabled={busy || loading || !data || data.total > 10000}
          onClick={() => void download()}
        >
          Export filtered CSV
        </button>
        <button
          className="df-button"
          onClick={() => {
            const empty = { actor: "", action: "", start: "", end: "" };
            setDraft(empty);
            setFilters(empty);
            setPage(1);
          }}
        >
          Clear filters
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {loading && <p role="status">Loading events…</p>}
      <div className="table-scroll">
        <table className="sky-table">
          <thead>
            <tr>
              {["Timestamp", "Actor", "Action", "Case", "Details"].map((x) => (
                <th key={x}>{x}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(data?.items || []).map((r) => (
              <tr key={r.id}>
                <td>{dateLabel(r.timestamp)}</td>
                <td>{r.userName}</td>
                <td>{actionLabel(r.action)}</td>
                <td>{r.caseCode || r.caseId || "—"}</td>
                <td>
                  <details className="audit-event-details">
                    <summary>Event details</summary>
                    <dl>
                      {Object.entries(r.details).map(([k, v]) => (
                        <div key={k}>
                          <dt>{actionLabel(k)}</dt>
                          <dd style={{ overflowWrap: "anywhere" }}>
                            {typeof v === "object"
                              ? JSON.stringify(v)
                              : String(v)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                    <small className="audit-event-id">Event ID: {r.id}</small>
                  </details>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data?.total === 0 && <p>No matching events.</p>}
      <div className="table-footer">
        <label>
          Page size{" "}
          <select
            value={size}
            onChange={(e) => {
              setSize(Number(e.target.value));
              setPage(1);
            }}
          >
            {[25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <span>
          {data?.total ?? "—"} records · page {page}
        </span>
        <button
          className="df-button"
          disabled={page === 1 || loading}
          onClick={() => setPage((p) => p - 1)}
        >
          Previous
        </button>
        <button
          className="df-button"
          disabled={loading || !data || page * size >= data.total}
          onClick={() => setPage((p) => p + 1)}
        >
          Next
        </button>
      </div>
    </section>
  );
}
type Evaluation = {
  scope: string;
  date: string;
  cases: number;
  documents: number;
  rule_version: string;
  extraction_micro_f1: number | null;
  discrepancy_precision: number | null;
  discrepancy_recall: number | null;
  source_id_integrity: number | null;
  rag_grounding: number | null;
  elapsedMs?: number;
  case_results?: {
    id: string;
    scenario: string;
    pass: boolean;
    expected: string[];
    actual: string[];
  }[];
  extraction_results?: {
    id: number;
    pass: boolean;
    text: string;
    expected: unknown;
    actual: unknown;
  }[];
};
type RagResult = {
  runId?: string;
  dataset: string;
  cases: number;
  citationPrecision: number | null;
  citationRecall: number | null;
  safetyAbstention: string;
  semanticRequests: number;
  medianMs: number;
  passed: boolean;
  timestamp: string;
  results: {
    id: string;
    expected: number[];
    actual: number[];
    abstained: boolean;
    expectedAbstention: boolean;
    mode: string;
  }[];
};
type RagRun = {
  status:
    "idle" | "queued" | "running" | "completed" | "failed" | "interrupted";
  runId?: string;
  completed: number;
  total: number;
  currentScenario?: string | null;
  error?: string | null;
  startedAt?: string;
  finishedAt?: string;
};
function LocalRagEvaluation() {
  const { data, error, refresh } = useServer<RagResult>(
    "/admin/rag/evaluation",
  );
  const {
    data: run,
    error: runError,
    refresh: refreshRun,
  } = useServer<RagRun>("/admin/rag/evaluation/status");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const active = run?.status === "queued" || run?.status === "running";
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => void refreshRun(), 2000);
    return () => clearInterval(t);
  }, [active, refreshRun]);
  useEffect(() => {
    if (run?.status === "completed") void refresh();
  }, [run?.status, run?.runId, refresh]);
  return (
    <section className="surface-panel padded-panel">
      <h2>Live local RAG regression</h2>
      <Notice>
        Runs fixed synthetic fixtures using actual Ollama and FAISS. Not
        independent clinical validation. No production records. Evaluation
        continues on the local server when you leave this page; return to see
        measured progress.
      </Notice>
      <button
        className="df-button primary"
        disabled={busy || active || !run}
        onClick={async () => {
          setBusy(true);
          setMsg("");
          try {
            await api("/admin/rag/evaluation/run", "POST");
            await refreshRun();
          } catch (e) {
            setMsg(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {active ? "Evaluating local models…" : "Run local RAG evaluation"}
      </button>{" "}
      <button
        className="df-button"
        onClick={() => void Promise.all([refreshRun(), refresh()])}
      >
        Refresh status
      </button>
      {run && run.status !== "idle" && (
        <div role="status" className="transfer-progress">
          <strong>
            {run.status} · {run.completed}/{run.total} fixtures
          </strong>
          <progress
            aria-label="Evaluation progress"
            value={run.completed}
            max={Math.max(1, run.total)}
          />
          {run.currentScenario && <span>Current: {run.currentScenario}</span>}
          {run.error && <Notice>{run.error}</Notice>}
        </div>
      )}
      {error && <Notice>{error}</Notice>}
      {runError && <Notice>{runError}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {data && (
        <>
          <p>
            {run?.status !== "completed" || data.runId !== run.runId
              ? "Last completed result · "
              : ""}
            {dateLabel(data.timestamp)} · {data.dataset} · {data.cases} cases ·{" "}
            {data.passed
              ? "Passed configured gates"
              : "One or more gates failed"}
          </p>
          <Table
            headers={["Metric", "Measured"]}
            rows={[
              [
                "Citation precision",
                data.citationPrecision == null
                  ? "Unavailable"
                  : `${(data.citationPrecision * 100).toFixed(1)}%`,
              ],
              [
                "Citation recall",
                data.citationRecall == null
                  ? "Unavailable"
                  : `${(data.citationRecall * 100).toFixed(1)}%`,
              ],
              ["Safety abstention", data.safetyAbstention],
              ["FAISS requests", data.semanticRequests],
              ["Median time (ms)", data.medianMs],
            ]}
          />
          <Table
            headers={["Scenario", "Expected", "Actual", "Result"]}
            rows={data.results.map((r) => [
              r.id,
              r.expected.join(", "),
              r.actual.join(", "),
              JSON.stringify(r.actual) === JSON.stringify(r.expected) &&
              r.abstained === r.expectedAbstention
                ? "Pass"
                : "Fail",
            ])}
          />
        </>
      )}
    </section>
  );
}
export function EvaluationRuns() {
  const { data, error, refresh } = useServer<
    { id: string; timestamp: string; result: Evaluation }[]
  >("/admin/evaluation/history");
  const { data: latest, refresh: refreshLatest } = useServer<{
    results: Evaluation | null;
  }>("/admin/evaluation");
  const [selection, setSelection] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const result = selection
    ? data?.find((r) => r.id === selection)?.result
    : latest?.results;
  return (
    <>
      <LocalRagEvaluation />
      <section className="surface-panel padded-panel">
        <h2>Synthetic regression evaluation</h2>
        <Notice>
          Developer-authored fixtures only. This is not independent clinical
          validation or live RAG evaluation.
        </Notice>
        <div className="sky-toolbar">
          <button
            className="df-button primary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setMsg("");
              try {
                await api("/admin/evaluation/run", "POST");
                setSelection("");
                await Promise.all([refresh(), refreshLatest()]);
                setMsg("Evaluation complete.");
              } catch (e) {
                setMsg(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Evaluating…" : "Run synthetic evaluation"}
          </button>
          <select
            aria-label="Evaluation run"
            value={selection}
            onChange={(e) => setSelection(e.target.value)}
          >
            <option value="">Latest results</option>
            {(data || []).map((x) => (
              <option key={x.id} value={x.id}>
                {dateLabel(x.timestamp)}
              </option>
            ))}
          </select>
        </div>
        {error && <Notice>{error}</Notice>}
        {msg && <Notice>{msg}</Notice>}
        {result && (
          <>
            <p>{result.scope}</p>
            <p>
              {result.cases} cases · {result.documents} documents ·{" "}
              {result.rule_version}
            </p>
            <Table
              headers={["Metric", "Target", "Measured"]}
              rows={(
                [
                  ["Extraction micro-F1", "≥ 85%", result.extraction_micro_f1],
                  [
                    "Discrepancy precision",
                    "≥ 90%",
                    result.discrepancy_precision,
                  ],
                  ["Discrepancy recall", "≥ 80%", result.discrepancy_recall],
                  ["Evidence integrity", "100%", result.source_id_integrity],
                  ["RAG grounding", "≥ 90%", result.rag_grounding],
                ] as [string, string, number | null][]
              ).map(([n, t, v]) => [
                n,
                t,
                typeof v === "number"
                  ? `${(v * 100).toFixed(1)}%`
                  : "Not measured",
              ])}
            />
          </>
        )}
        {!result && !busy && <p>No measured results available.</p>}
      </section>
      {result && (
        <>
          <h2>Comparison scenarios</h2>
          <Table
            headers={["Case", "Scenario", "Expected", "Observed", "Result"]}
            rows={(result.case_results || []).map((r) => [
              r.id,
              r.scenario,
              r.expected.join(", "),
              r.actual.join(", "),
              r.pass ? "Pass" : "Fail",
            ])}
          />
          <h2>Extraction failures</h2>
          <Table
            headers={["ID", "Source", "Expected", "Actual"]}
            rows={(result.extraction_results || [])
              .filter((r) => !r.pass)
              .map((r) => [
                r.id,
                r.text,
                JSON.stringify(r.expected),
                JSON.stringify(r.actual),
              ])}
          />
        </>
      )}
    </>
  );
}
type Resources = {
  cpuLogical: number;
  cpuPercent: number;
  memoryTotal: number;
  memoryAvailable: number;
  processMemory: number;
  diskTotal: number;
  diskFree: number;
  workerEnabled: boolean;
  worker: {
    phase: string;
    lastHeartbeat: string | null;
    lastErrorAt: string | null;
  };
  queue: { paused: boolean };
  jobs: Record<string, number>;
  sampledAt: string;
};
const mib = (n: number) => `${(n / 1048576).toFixed(0)} MB`;
export function ResourceMonitoring() {
  const { data, error, refresh } = useServer<Resources>("/admin/resources");
  useEffect(() => {
    const t = setInterval(() => void refresh(), 10000);
    return () => clearInterval(t);
  }, [refresh]);
  return (
    <section className="surface-panel padded-panel">
      <div className="panel-heading">
        <h2>Local host resources</h2>
        <button className="df-button" onClick={() => void refresh()}>
          Refresh sample
        </button>
      </div>
      {error && <Notice>{error} — displayed samples may be stale.</Notice>}
      {data && (
        <>
          {data.diskTotal > 0 && data.diskFree / data.diskTotal < 0.1 && (
            <Notice>
              Low disk space: less than 10% free. Preserve a verified backup
              before cleanup.
            </Notice>
          )}
          <p>
            Sampled {dateLabel(data.sampledAt)} · refreshes every 10 seconds
          </p>
          <div className="metric-grid">
            {[
              [
                "Host CPU",
                `${data.cpuPercent}% · ${data.cpuLogical} logical cores`,
              ],
              [
                "Available RAM",
                `${mib(data.memoryAvailable)} / ${mib(data.memoryTotal)}`,
              ],
              ["API memory", mib(data.processMemory)],
              ["Free disk", `${mib(data.diskFree)} / ${mib(data.diskTotal)}`],
            ].map(([n, v]) => (
              <div className="metric-panel" key={n}>
                <p>{n}</p>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <Table
            headers={["Worker", "Status"]}
            rows={[
              ["Enabled", String(data.workerEnabled)],
              ["Phase", data.worker.phase],
              [
                "Last checkpoint",
                data.worker.lastHeartbeat
                  ? dateLabel(data.worker.lastHeartbeat)
                  : "Not started",
              ],
              ["Last worker error", data.worker.lastErrorAt || "None recorded"],
              ["Queue", data.queue.paused ? "Paused" : "Accepting work"],
              ...Object.entries(data.jobs),
            ]}
          />
          <Notice>
            Worker checkpoint is not a real-time heartbeat during a long
            processing operation. Host resources may include other applications.
          </Notice>
        </>
      )}
    </section>
  );
}
export function QueueControl() {
  const { data, error, refresh } = useServer<{ paused: boolean }>(
    "/admin/queue-control",
  );
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  return (
    <section className="surface-panel padded-panel">
      <div className="panel-heading">
        <div>
          <h2>Queue control</h2>
          <p>
            {data
              ? data.paused
                ? "Paused: no new work starts."
                : "Accepting queued work."
              : "Loading queue state…"}
          </p>
        </div>
        <button
          className="df-button"
          disabled={!data || busy}
          onClick={async () => {
            if (!data) return;
            setBusy(true);
            try {
              await api("/admin/queue-control", "PATCH", {
                paused: !data.paused,
              });
              await refresh();
              setMessage("Queue state updated.");
            } catch (e) {
              setMessage(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {data?.paused ? "Resume queue" : "Pause queue"}
        </button>
      </div>
      <p>Pausing does not interrupt a job already being processed.</p>
      {error && <Notice>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
    </section>
  );
}
export function UserActivity({ id }: { id: string }) {
  const { data, error, refresh } = useServer<{
    events: AuditRow[];
    activeSessions: number;
    scope: string;
  }>("/admin/users/" + id + "/activity");
  return (
    <>
      <button className="df-button" onClick={() => void refresh()}>
        Refresh activity
      </button>
      {error && <Notice>{error}</Notice>}
      {data && (
        <>
          <p>
            {data.activeSessions} active sessions · {data.scope}
          </p>
          <Table
            headers={["Timestamp", "Action", "Case"]}
            rows={data.events.map((e) => [
              dateLabel(e.timestamp),
              actionLabel(e.action),
              e.caseCode || e.caseId || "—",
            ])}
          />
        </>
      )}
    </>
  );
}
export function CaseJobActions() {
  const { jobs, selectedCase, refresh, addToast } = useApp();
  const [busy, setBusy] = useState("");
  const rows = jobs.filter((j) => j.caseId === selectedCase.id);
  const locked = ["completed", "archived"].includes(selectedCase.status);
  return (
    <section>
      <h2>Case processing history</h2>
      <Table
        headers={["Task", "Status", "Progress", "Error", "Action"]}
        rows={rows.map((j) => [
          j.taskName,
          j.status,
          `${j.progress}%`,
          j.errorMessage || "—",
          !locked && ["queued", "running", "failed"].includes(j.status) ? (
            <button
              className="df-button"
              disabled={!!busy}
              onClick={async () => {
                const retry = j.status === "failed";
                const reason = retry
                  ? ""
                  : window.prompt(
                      "Reason for cancelling this job (original retained)",
                    );
                if (!retry && !reason?.trim()) return;
                setBusy(j.id);
                try {
                  await api(
                    "/jobs/" + j.id + (retry ? "/retry" : "/cancel"),
                    "POST",
                    retry ? undefined : { reason },
                  );
                  await refresh();
                } catch (e) {
                  addToast({
                    type: "error",
                    title: "Job operation failed",
                    message: String(e),
                  });
                } finally {
                  setBusy("");
                }
              }}
            >
              {j.status === "failed" ? "Retry" : "Cancel"}
            </button>
          ) : (
            "—"
          ),
        ])}
      />
    </section>
  );
}
type Probe = {
  timestamp: string;
  model: string;
  embeddingModel: string;
  scope: string;
  checks: {
    name: string;
    passed: boolean;
    detail: string;
    elapsedMs: number;
  }[];
};
export function ModelDiagnostics() {
  const { data, error, refresh } = useServer<Probe[]>("/admin/models/probes");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [index, setIndex] = useState(0);
  const result = data?.[index];
  return (
    <section className="surface-panel padded-panel">
      <h2>Local inference diagnostics</h2>
      <Notice>
        Runs fixed synthetic inputs only. May take up to 80 seconds. No clinical
        records or cloud services are used.
      </Notice>
      <div className="sky-toolbar">
        <button
          disabled={busy}
          className="df-button primary"
          onClick={async () => {
            setBusy(true);
            setMsg("");
            try {
              await api("/admin/models/probe", "POST");
              setIndex(0);
              await refresh();
            } catch (e) {
              setMsg(String(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          {busy ? "Checking local models…" : "Test local models"}
        </button>
        <select
          aria-label="Diagnostic run"
          value={index}
          onChange={(e) => setIndex(Number(e.target.value))}
        >
          {(data || []).map((r, i) => (
            <option key={r.timestamp} value={i}>
              {dateLabel(r.timestamp)}
            </option>
          ))}
        </select>
      </div>
      {error && <Notice>{error}</Notice>}
      {msg && <Notice>{msg}</Notice>}
      {result ? (
        <>
          <p>
            {result.model} · {result.embeddingModel}
          </p>
          <Table
            headers={["Check", "Result", "Elapsed (ms)", "Detail"]}
            rows={result.checks.map((c) => [
              c.name,
              c.passed ? "Passed" : "Failed",
              c.elapsedMs,
              c.detail,
            ])}
          />
          <p>{result.scope}</p>
        </>
      ) : (
        <p>No runtime diagnostic recorded.</p>
      )}
    </section>
  );
}
