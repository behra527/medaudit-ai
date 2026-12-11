import { requestId as newRequestId } from "../lib/requestId";
import { useEffect, useRef, useState } from "react";
import {
  Bell,
  RefreshCw,
  UploadCloud,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { useApp } from "../context/AppContext";
import { useServer } from "../lib/useServer";
import { api } from "../lib/api";
import { postDocument } from "../lib/uploadTransport";
import { validateUploadMeta } from "../lib/uploadQueue";
import { runBulk, type BulkState } from "../lib/bulkProcessing";
import type { NavTab } from "../lib/navigation";
import { Page } from "./PortalViews";
import "../styles/operations.css";

type Counts = Record<string, number>;
type Trend = {
  date: string;
  uploads: number;
  processed: number;
  reviewDecisions: number;
  finalizations: number;
};
type Analytics = {
  scope: string;
  days: number;
  timezone: string;
  cases: Counts;
  documents: Counts;
  jobs: Counts;
  activeFindings: number;
  retiredFindings: number;
  unresolved: number;
  resolved: number;
  resolutionPercent: number | null;
  categories: Counts;
  reviewStatuses: Counts;
  trend: Trend[];
  backlog: {
    caseId: string;
    caseCode: string;
    status: string;
    pending: number;
  }[];
  backlogTruncated: boolean;
};
const total = (r: Counts) => Object.values(r).reduce((a, b) => a + b, 0);
const pretty = (s: string) => s.replaceAll("_", " ");
function Distribution({ title, values }: { title: string; values: Counts }) {
  const sorted = Object.entries(values).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...sorted.map((x) => x[1]));
  return (
    <section className="surface-panel ops-card">
      <h2>{title}</h2>
      {!sorted.length ? (
        <p>No records</p>
      ) : (
        sorted.map(([k, v]) => (
          <div className="ops-bar-row" key={k}>
            <span>{pretty(k)}</span>
            <strong>{v}</strong>
            <progress aria-label={pretty(k)} value={v} max={max} />
          </div>
        ))
      )}
    </section>
  );
}
export function AnalyticsView() {
  const { currentUser, setSelectedCaseId, setCurrentNavTab } = useApp();
  const [days, setDays] = useState(30);
  const { data, error, loading, refresh } = useServer<Analytics>(
    "/operations/analytics?days=" + days,
  );
  const [series, setSeries] =
    useState<Exclude<keyof Trend, "date">>("processed");
  const admin = currentUser.role === "administrator";
  const max = Math.max(1, ...(data?.trend || []).map((x) => x[series]));
  return (
    <Page
      title="Operational Analytics"
      description={
        admin
          ? "System-wide synthetic documentation metrics."
          : "Metrics for your assigned synthetic cases."
      }
      action={
        <button className="df-button" onClick={() => void refresh()}>
          <RefreshCw size={16} /> Refresh
        </button>
      }
    >
      <div className="surface-panel ops-card">
        <strong>
          Scope:{" "}
          {admin
            ? "All non-discarded cases"
            : "Your non-discarded assigned cases"}
        </strong>
        <p>
          Current inventory is a snapshot; the activity chart uses recorded
          audit events in UTC. No clinical accuracy or staff performance score
          is inferred.
        </p>
        <label className="ops-inline">
          Activity window{" "}
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                {n} days
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && (
        <div role="alert" className="empty-panel">
          {error}
          {data ? " — displayed data may be stale." : ""}
        </div>
      )}
      {loading && !data && <p role="status">Loading analytics…</p>}
      {data && (
        <>
          <div className="ops-metrics">
            {[
              ["Cases", total(data.cases)],
              ["Active documents", data.documents.indexed || 0],
              ["Unresolved findings", data.unresolved],
              ["Historical findings", data.retiredFindings],
              [
                "Resolved active findings",
                data.resolutionPercent === null
                  ? "N/A"
                  : `${data.resolutionPercent}%`,
              ],
              ["Completed jobs", data.jobs.completed || 0],
            ].map(([k, v]) => (
              <div className="surface-panel ops-card" key={k}>
                <small>{k}</small>
                <strong className="ops-number">{v}</strong>
              </div>
            ))}
          </div>
          <section className="surface-panel ops-card">
            <div className="ops-heading">
              <div>
                <h2>Recorded activity</h2>
                <p>
                  {data.days} days · UTC ·{" "}
                  {data.trend.reduce((n, x) => n + x[series], 0)} events
                </p>
              </div>
              <select
                aria-label="Activity series"
                value={series}
                onChange={(e) => setSeries(e.target.value as typeof series)}
              >
                <option value="processed">Documents processed</option>
                <option value="uploads">Documents uploaded</option>
                <option value="reviewDecisions">Review decisions</option>
                <option value="finalizations">Report finalizations</option>
              </select>
            </div>
            <div
              className="ops-trend"
              role="img"
              aria-label={data.trend
                .map((x) => `${x.date}: ${x[series]}`)
                .join(", ")}
            >
              {data.trend.map((x) => (
                <div
                  className="ops-trend-column"
                  key={x.date}
                  title={`${x.date}: ${x[series]}`}
                >
                  <div style={{ height: `${(x[series] / max) * 100}%` }} />
                </div>
              ))}
            </div>
            <div className="ops-heading">
              <small>{data.trend[0]?.date}</small>
              <small>{data.trend.at(-1)?.date}</small>
            </div>
            <details>
              <summary>Show daily activity table</summary>
              <div className="ops-table">
                <table>
                  <thead>
                    <tr>
                      <th>Date (UTC)</th>
                      <th>Uploads</th>
                      <th>Processed</th>
                      <th>Decisions</th>
                      <th>Finalizations</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.trend.map((x) => (
                      <tr key={x.date}>
                        <td>{x.date}</td>
                        <td>{x.uploads}</td>
                        <td>{x.processed}</td>
                        <td>{x.reviewDecisions}</td>
                        <td>{x.finalizations}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
          <div className="ops-distributions">
            <Distribution title="Case status" values={data.cases} />
            <Distribution
              title="Document processing state"
              values={data.documents}
            />
            <Distribution
              title="Active finding categories"
              values={data.categories}
            />
            <Distribution
              title="Review decisions — active findings"
              values={data.reviewStatuses}
            />
            <Distribution title="Processing jobs" values={data.jobs} />
          </div>
          <section className="surface-panel ops-card">
            <h2>Review backlog</h2>
            <p>
              Cases with unresolved active findings, largest first.{" "}
              {data.backlogTruncated ? "Showing first 50 cases." : ""}
            </p>
            {!data.backlog.length ? (
              <p>No unresolved findings in scope.</p>
            ) : (
              <div className="ops-table">
                <table>
                  <thead>
                    <tr>
                      <th>Case</th>
                      <th>Status</th>
                      <th>Pending</th>
                      {!admin && <th>Action</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {data.backlog.map((c) => (
                      <tr key={c.caseId}>
                        <td>{c.caseCode}</td>
                        <td>{pretty(c.status)}</td>
                        <td>{c.pending}</td>
                        {!admin && (
                          <td>
                            <button
                              className="df-button"
                              onClick={() => {
                                setSelectedCaseId(c.caseId);
                                setCurrentNavTab("review");
                              }}
                            >
                              Review
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </Page>
  );
}

export function NotificationsView() {
  const { setSelectedCaseId, setCurrentNavTab, currentUser, inbox } = useApp();
  const { data, error, loading, refresh, busy } = inbox;
  const [filter, setFilter] = useState("all");
  const [mutationError, setMutationError] = useState("");
  const items = (data?.items || []).filter((x) => filter === "all" || !x.read);
  async function read(ids: string[]) {
    if (!ids.length) return;
    setMutationError("");
    try {
      await inbox.read(ids);
    } catch (e) {
      setMutationError(String(e));
      void refresh();
    }
  }
  return (
    <Page
      title="Notifications"
      description="Local processing and case activity. Read state is saved for your account."
      action={
        <button className="df-button" onClick={() => void refresh()}>
          <RefreshCw size={16} /> Refresh
        </button>
      }
    >
      <section className="surface-panel ops-card">
        <div className="ops-heading">
          <div>
            <h2>Activity inbox</h2>
            <p>
              {data
                ? `${data.unread} unread · latest ${data.limit} events/outcomes`
                : "Loading inbox…"}
            </p>
          </div>
          <div className="ops-actions">
            <select
              aria-label="Notification filter"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            >
              <option value="all">All</option>
              <option value="unread">Unread</option>
            </select>
            <button
              className="df-button"
              disabled={busy || !data?.unread}
              onClick={() =>
                void read(
                  data?.items.filter((x) => !x.read).map((x) => x.id) || [],
                )
              }
            >
              Mark all read
            </button>
          </div>
        </div>
        {(error || mutationError) && (
          <p role="alert">{mutationError || error}</p>
        )}
        {!items.length && (
          <p>{loading ? "Loading…" : "No notifications to display."}</p>
        )}
        {items.map((x) => (
          <article
            className={"ops-notification " + (!x.read ? "unread" : "")}
            key={x.id}
          >
            <span className="ops-notification-icon">
              {x.kind === "job_failed" ? (
                <AlertCircle size={20} />
              ) : x.kind === "job_completed" ? (
                <CheckCircle2 size={20} />
              ) : (
                <Bell size={20} />
              )}
            </span>
            <div>
              <strong>{x.title}</strong>
              <p>
                {x.caseCode} · {new Date(x.timestamp).toLocaleString()}
              </p>
              <small>{x.read ? "Read" : "Unread"}</small>
            </div>
            <div className="ops-actions">
              {!x.read && (
                <button
                  className="df-button"
                  disabled={busy}
                  onClick={() => void read([x.id])}
                >
                  Mark read
                </button>
              )}
              <button
                className="df-button"
                disabled={busy}
                onClick={() => {
                  if (!x.read) void read([x.id]);
                  if (currentUser.role !== "administrator")
                    setSelectedCaseId(x.caseId);
                  setCurrentNavTab(x.target);
                }}
              >
                Open
              </button>
            </div>
          </article>
        ))}
        <small>
          Job outcomes reflect current state; retried jobs may leave this inbox.
          Audit logs retain historical events.
        </small>
      </section>
    </Page>
  );
}

type Category = "admission_note" | "medication_list" | "discharge_summary";
type Row = {
  id: string;
  file: File;
  caseId: string;
  category: Category | "";
  state: BulkState;
  error?: string;
  progress?: number | null;
};
export function BulkProcessingView() {
  const { cases, uploadLimitMB, refresh } = useApp();
  const [rows, setRows] = useState<Row[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const stop = useRef(false);
  const running = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      stop.current = true;
    };
  }, []);
  const eligible = cases.filter(
    (c) => !["completed", "archived"].includes(c.status),
  );
  const pending = rows.filter((r) => r.state === "pending");
  const valid =
    !!pending.length &&
    pending.every((r) => r.category && eligible.some((c) => c.id === r.caseId));
  function patch(id: string, p: Partial<Row>) {
    if (alive.current)
      setRows((old) => old.map((r) => (r.id === id ? { ...r, ...p } : r)));
  }
  async function submit() {
    if (!valid || running.current) return;
    running.current = true;
    stop.current = false;
    setBusy(true);
    setNotice("");
    try {
      await runBulk(
        rows,
        async (r) => {
          const form = new FormData();
          form.append("file", r.file);
          form.append("type", r.category);
          await postDocument(
            "/cases/" + r.caseId + "/documents",
            form,
            (progress) => patch(r.id, { progress }),
          );
        },
        (id, state, error) => patch(id, { state, error }),
        () => stop.current,
      );
      await refresh();
      if (alive.current)
        setNotice(
          "Submission finished or stopped. Accepted files are queued for server processing, not necessarily indexed. Check each case library for final status.",
        );
    } finally {
      running.current = false;
      if (alive.current) setBusy(false);
    }
  }
  return (
    <Page
      title="Bulk Document Processing"
      description="Queue new synthetic documents across assigned cases, one file at a time."
    >
      <section className="surface-panel ops-card">
        <div className="ops-heading">
          <div>
            <h2>Prepare a batch</h2>
            <p>
              Up to 30 files per batch · maximum {uploadLimitMB} MB per file.
              Explicit case and category required for every file.
            </p>
          </div>
          <UploadCloud size={28} />
        </div>
        <p>
          New documents only; use Upload Documents for replacement versions.
          Leaving this screen stops submission after the current request;
          accepted server jobs continue. Failed or uncertain uploads must be
          checked in the library before retrying.
        </p>
        <label className="df-button ops-file">
          Choose files
          <input
            type="file"
            multiple
            accept=".pdf,.txt,.png,.jpg,.jpeg"
            disabled={busy || rows.length >= 30 || !eligible.length}
            onChange={(e) => {
              const files = Array.from(e.target.files || []);
              const errors: string[] = [];
              const allowed: Row[] = [];
              for (const file of files) {
                const error = validateUploadMeta(file, uploadLimitMB);
                if (error) {
                  errors.push(`${file.name}: ${error}`);
                  continue;
                }
                if (rows.length + allowed.length >= 30) {
                  errors.push(
                    "Batch limit reached; remaining files not added.",
                  );
                  break;
                }
                allowed.push({
                  id: newRequestId(),
                  file,
                  caseId: "",
                  category: "",
                  state: "pending",
                });
              }
              setRows((old) => [...old, ...allowed]);
              setNotice(errors.join(" "));
              e.target.value = "";
            }}
          />
        </label>
        {!eligible.length && (
          <p>No open assigned cases. Create or reopen a case first.</p>
        )}
        {notice && <p role="status">{notice}</p>}
        <div className="ops-metrics">
          {(["pending", "sending", "accepted", "failed"] as const).map((k) => (
            <div className="ops-card ops-count" key={k}>
              <small>{pretty(k)}</small>
              <strong>{rows.filter((r) => r.state === k).length}</strong>
            </div>
          ))}
        </div>
        {rows.length > 0 && (
          <div className="ops-table">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>Target case</th>
                  <th>Category</th>
                  <th>Submission</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <strong>{r.file.name}</strong>
                      <small>{Math.ceil(r.file.size / 1024)} KB</small>
                    </td>
                    <td>
                      <select
                        aria-label={`Target case for ${r.file.name}`}
                        value={r.caseId}
                        disabled={busy || r.state !== "pending"}
                        onChange={(e) =>
                          patch(r.id, { caseId: e.target.value })
                        }
                      >
                        <option value="">Select case</option>
                        {eligible.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.caseCode}
                          </option>
                        ))}
                        {r.caseId &&
                          !eligible.some((c) => c.id === r.caseId) && (
                            <option value={r.caseId}>Unavailable case</option>
                          )}
                      </select>
                    </td>
                    <td>
                      <select
                        aria-label={`Category for ${r.file.name}`}
                        value={r.category}
                        disabled={busy || r.state !== "pending"}
                        onChange={(e) =>
                          patch(r.id, {
                            category: e.target.value as Row["category"],
                          })
                        }
                      >
                        <option value="">Select category</option>
                        {(
                          [
                            "admission_note",
                            "medication_list",
                            "discharge_summary",
                          ] as const
                        ).map((c) => (
                          <option key={c} value={c}>
                            {pretty(c)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <strong>
                        {r.state === "accepted"
                          ? "Accepted / queued"
                          : r.state === "sending"
                            ? `Sending ${r.progress ?? 0}%`
                            : pretty(r.state)}
                      </strong>
                      {r.error && <small role="alert">{r.error}</small>}
                    </td>
                    <td>
                      <button
                        className="df-button"
                        disabled={busy}
                        onClick={() =>
                          setRows((old) => old.filter((x) => x.id !== r.id))
                        }
                      >
                        {r.state === "pending" ? "Remove" : "Dismiss"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="ops-actions">
          <button
            className="df-button primary"
            disabled={busy || !valid}
            onClick={() => void submit()}
          >
            Queue {pending.length} pending files
          </button>
          {busy && (
            <button
              className="df-button"
              onClick={() => {
                stop.current = true;
                setNotice("Stopping after the current request…");
              }}
            >
              Stop after current file
            </button>
          )}
        </div>
      </section>
    </Page>
  );
}
