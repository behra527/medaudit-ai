import { QueueControl } from "./AdvancedOperations";
import { api } from "../lib/api";
import React, { useState } from "react";
import { useApp } from "../context/AppContext";
import { Clock, CheckCircle2, AlertCircle, RotateCw } from "lucide-react";
export const ProcessingQueueView: React.FC = () => {
  const { jobs, retryJob, refresh, addToast } = useApp();
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const shown = jobs.filter(
    (j) =>
      (filter === "all" || j.status === filter) &&
      `${j.id} ${j.caseCode} ${j.taskName}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  return (
    <div className="content-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Operations</div>
          <h1>Processing Jobs</h1>
          <p>Inspect persistent local processing jobs.</p>
        </div>
        <span className="demo-pill">Local worker</span>
      </div>
      <QueueControl />
      <div className="metric-grid">
        {[
          {
            label: "Completed",
            value: jobs.filter((j) => j.status === "completed").length,
            icon: CheckCircle2,
          },
          {
            label: "Queued / running",
            value: jobs.filter(
              (j) => j.status === "queued" || j.status === "running",
            ).length,
            icon: Clock,
          },
          {
            label: "Failed",
            value: jobs.filter((j) => j.status === "failed").length,
            icon: AlertCircle,
          },
        ].map((m) => (
          <div className="metric-panel" key={m.label}>
            <div>
              <m.icon size={20} />
              {m.label}
            </div>
            <strong>{m.value}</strong>
          </div>
        ))}
      </div>
      <section className="surface-panel">
        <div className="panel-heading">
          <div>
            <h2>Document jobs</h2>
            <p>{shown.length} jobs shown</p>
          </div>
          <label className="search-control">
            <input
              aria-label="Search jobs"
              placeholder="Search jobs"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="field-inline">
            Status
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              {[
                "all",
                "queued",
                "running",
                "completed",
                "failed",
                "cancelled",
              ].map((x) => (
                <option key={x} value={x}>
                  {x === "all" ? "All jobs" : x}
                </option>
              ))}
            </select>
          </label>
        </div>
        {shown.map((j) => (
          <article key={j.id} className="case-row">
            <div className="case-row-title">
              <span className="eyebrow">
                {j.caseCode} · {j.id}
              </span>
              <h3>{j.taskName}</h3>
              <p>
                Queued: {j.createdAt || "—"} · Started:{" "}
                {j.startedAt || "Not started"}
                {j.completedAt ? ` · Completed: ${j.completedAt}` : ""}
              </p>
              {j.cancellationReason && <p>Cancelled: {j.cancellationReason}</p>}
              {j.errorMessage && <p className="error-text">{j.errorMessage}</p>}
            </div>
            <div className="case-row-progress">
              <span
                className={`status-chip ${j.status === "completed" ? "done" : ""}`}
              >
                {j.status}
              </span>
              <div className="progress-label">
                <span>Progress</span>
                <strong>{j.progress}%</strong>
              </div>
              <progress value={j.progress} max={100} />
            </div>
            {["queued", "running"].includes(j.status) && (
              <button
                className="df-button"
                onClick={async () => {
                  const reason = window.prompt(
                    "Reason for cancelling this job; original document remains on record",
                  );
                  if (!reason?.trim()) return;
                  try {
                    await api("/jobs/" + j.id + "/cancel", "POST", { reason });
                    await refresh();
                  } catch (e) {
                    addToast({
                      type: "error",
                      title: "Cancellation failed",
                      message: String(e),
                    });
                  }
                }}
              >
                Cancel job
              </button>
            )}
            {j.status === "failed" && (
              <button className="df-button" onClick={() => retryJob(j.id)}>
                <RotateCw size={15} /> Retry
              </button>
            )}
          </article>
        ))}
        {!shown.length && (
          <div className="empty-panel">
            <h3>No jobs with this status</h3>
          </div>
        )}
      </section>
    </div>
  );
};
