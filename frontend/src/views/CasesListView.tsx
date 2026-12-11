import { api } from "../lib/api";
import React, { useState } from "react";
import { Modal } from "../components/ui/Modal";
import { useApp } from "../context/AppContext";
import {
  Search,
  ArrowRight,
  FolderOpen,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
export const CasesListView: React.FC = () => {
  const {
    cases,
    setSelectedCaseId,
    setCurrentNavTab,
    createCase,
    archiveCase,
    editCase,
    refresh,
  } = useApp();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const [sort, setSort] = useState("code");
  const [code, setCode] = useState("");
  const [label, setLabel] = useState("");
  const [error, setError] = useState("");
  const [archive, setArchive] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const filtered = cases
    .filter(
      (c) =>
        (status === "all" || c.status === status) &&
        `${c.caseCode} ${c.patientPseudonym} ${c.primaryDiagnosis}`
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "progress"
        ? b.resolvedCount - a.resolvedCount
        : a.caseCode.localeCompare(b.caseCode),
    );
  const last = Math.max(0, Math.ceil(filtered.length / 8) - 1),
    current = Math.min(page, last);
  const flags = cases.reduce((a, c) => a + c.discrepancyCount, 0),
    resolved = cases.reduce((a, c) => a + c.resolvedCount, 0);
  return (
    <div className="content-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Clinical workspace</div>
          <h1>Clinical Cases</h1>
          <p>Find a case and continue its document review.</p>
        </div>
        <button
          className="df-button primary"
          onClick={() => {
            setEditId(null);
            setCode("");
            setLabel("");
            setError("");
            setOpen(true);
          }}
        >
          Create synthetic case
        </button>
      </div>
      <div className="metric-grid">
        {[
          {
            label: "Total cases",
            value: cases.length,
            icon: FolderOpen,
            detail: "Your authorized cases",
          },
          {
            label: "Pending findings",
            value: flags - resolved,
            icon: AlertCircle,
            detail: "Awaiting reviewer decision",
          },
          {
            label: "Reviewed findings",
            value: resolved,
            icon: CheckCircle2,
            detail: `${flags} findings in total`,
          },
        ].map((m) => (
          <div className="metric-panel" key={m.label}>
            <div>
              <m.icon size={20} />
              <span>{m.label}</span>
            </div>
            <strong>{m.value}</strong>
            <p>{m.detail}</p>
          </div>
        ))}
      </div>
      {error && !open && (
        <div role="alert" className="auth-error">
          {error}
        </div>
      )}
      <section className="surface-panel">
        <div className="panel-heading">
          <div>
            <h2>Case registry</h2>
            <p>
              {filtered.length} of {cases.length} cases
            </p>
          </div>
          <label className="search-control">
            <Search size={18} />
            <input
              aria-label="Search patient cases"
              placeholder="Search case, name or diagnosis"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <label className="field-inline">
            Status
            <select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(0);
              }}
            >
              <option value="all">All cases</option>
              <option value="new">New</option>
              <option value="in_review">In review</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </label>
          <label className="field-inline">
            Sort
            <select
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(0);
              }}
            >
              <option value="code">Case code</option>
              <option value="progress">Reviewed count</option>
            </select>
          </label>
        </div>
        <div className="case-list">
          {filtered.slice(current * 8, current * 8 + 8).map((c) => (
            <article className="case-row" key={c.id}>
              <div className="case-row-title">
                <span className="eyebrow">{c.caseCode}</span>
                <h3>{c.patientPseudonym.replace(" (Synthetic)", "")}</h3>
                <p>{c.primaryDiagnosis}</p>
                <small>
                  {c.documentsCount} documents · {c.ownerName}
                </small>
              </div>
              <div className="case-row-progress">
                <span
                  className={`status-chip ${c.status === "completed" ? "done" : ""}`}
                >
                  {c.status.replace("_", " ")}
                </span>
                <div className="progress-label">
                  <span>Review progress</span>
                  <strong>
                    {c.resolvedCount}/{c.discrepancyCount}
                  </strong>
                </div>
                <progress
                  value={c.resolvedCount}
                  max={Math.max(1, c.discrepancyCount)}
                />
              </div>
              <button
                className="df-button primary"
                onClick={() => {
                  setSelectedCaseId(c.id);
                  setCurrentNavTab("review");
                }}
              >
                Open review <ArrowRight size={16} />
              </button>
              {c.status !== "archived" && (
                <div className="user-actions">
                  <button
                    className="df-button"
                    disabled={c.status === "completed"}
                    onClick={() => {
                      setEditId(c.id);
                      setCode(c.caseCode);
                      setLabel(c.patientPseudonym.replace(" (Synthetic)", ""));
                      setError("");
                      setOpen(true);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="df-button"
                    disabled={c.status !== "completed"}
                    onClick={() => setArchive(c.id)}
                  >
                    Archive
                  </button>
                  {c.status === "new" && !c.documentsCount && (
                    <button
                      className="df-button"
                      disabled={busy}
                      onClick={async () => {
                        if (
                          !window.confirm(
                            "Discard this empty draft? The audit record will be retained.",
                          )
                        )
                          return;
                        setBusy(true);
                        try {
                          await api("/cases/" + c.id, "DELETE");
                          await refresh();
                          setError("");
                        } catch (e) {
                          setError(String(e));
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      Discard draft
                    </button>
                  )}
                </div>
              )}
            </article>
          ))}
          {!filtered.length && (
            <div className="empty-panel">
              <Search size={26} />
              <h3>No matching cases</h3>
              <button
                className="df-button"
                onClick={() => {
                  setStatus("all");
                  setQuery("");
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
        <div className="table-footer">
          <span>
            {filtered.length} records · Page {current + 1} of {last + 1}
          </span>
          <button
            className="df-button"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </button>
          <button
            className="df-button"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next
          </button>
        </div>
      </section>
      <Modal
        title={editId ? "Edit synthetic case" : "Create synthetic case"}
        isOpen={open}
        onClose={() => setOpen(false)}
      >
        <form
          className="sky-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            setBusy(true);
            try {
              if (!code.trim() || !label.trim())
                throw new Error("Both fields are required");
              if (editId) await editCase(editId, code, label);
              else await createCase(code, label);
              setOpen(false);
            } catch (e) {
              setError(
                e instanceof Error ? e.message : "Unable to create case",
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Case code
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <label>
            Synthetic label
            <input
              required
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="df-button primary" type="submit" disabled={busy}>
            {editId ? "Save changes" : "Create local case"}
          </button>
        </form>
      </Modal>
      <Modal
        title="Archive case"
        isOpen={archive !== null}
        onClose={() => setArchive(null)}
      >
        <p>
          Archive this case on the local server? Source records are retained.
        </p>
        <button
          className="df-button primary"
          onClick={async () => {
            try {
              if (archive) await archiveCase(archive);
              setArchive(null);
            } catch (e) {
              setError(String(e));
              setArchive(null);
            }
          }}
        >
          Confirm archive
        </button>
      </Modal>
    </div>
  );
};
