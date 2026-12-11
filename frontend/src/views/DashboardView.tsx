import { useServer } from "../lib/useServer";
import { useEffect } from "react";
import { useApp } from "../context/AppContext";
import {
  FolderOpen,
  AlertCircle,
  FileText,
  CheckCircle2,
  ArrowRight,
  ShieldCheck,
  UploadCloud,
  Search,
  Activity,
  Users,
  Clock,
} from "lucide-react";
function ClinicalIllustration() {
  return (
    <svg
      className="clinical-illustration"
      viewBox="0 0 250 194"
      aria-hidden="true"
    >
      <ellipse cx="130" cy="176" rx="111" ry="9" fill="#bcc8f0" />
      <path d="M19 175V64Q19 53 30 53H201Q212 53 212 64V175" fill="#a9b9e8" />
      <rect
        x="27"
        y="44"
        width="177"
        height="127"
        rx="8"
        fill="#fff"
        stroke="#8898d4"
      />
      <rect x="27" y="44" width="177" height="18" rx="8" fill="#4b49ac" />
      <path d="M27 54H204V62H27" fill="#4b49ac" />
      <circle cx="39" cy="53" r="2" fill="#fff" />
      <circle cx="47" cy="53" r="2" fill="#c6d5ff" />
      <rect x="38" y="72" width="43" height="85" rx="3" fill="#edf0fb" />
      <rect x="46" y="81" width="27" height="6" rx="3" fill="#7978e9" />
      {[99, 113, 127, 141].map((y) => (
        <rect
          key={y}
          x="46"
          y={y}
          width="27"
          height="4"
          rx="2"
          fill="#b7c0e2"
        />
      ))}
      <rect x="91" y="74" width="99" height="36" rx="5" fill="#dfe5fa" />
      <rect x="100" y="82" width="36" height="6" rx="3" fill="#4b49ac" />
      <path
        d="M101 99L118 91L132 98L145 85L159 94L178 81"
        stroke="#7978e9"
        strokeWidth="2"
        fill="none"
      />
      <rect x="91" y="119" width="99" height="38" rx="5" fill="#f2f4fd" />
      {[128, 139, 149].map((y) => (
        <path
          key={y}
          d={`M100 ${y}h67`}
          stroke="#b8c1e3"
          strokeWidth="4"
          strokeLinecap="round"
        />
      ))}
      <rect
        x="160"
        y="11"
        width="63"
        height="88"
        rx="5"
        fill="#fff"
        stroke="#8d97d2"
        transform="rotate(7 160 11)"
      />
      <path
        d="M169 26l36 5M168 43l40 5M167 54l40 5M166 65l25 4"
        stroke="#aab4e1"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <path
        d="M200 80l24 9v18c0 16-12 27-24 32-12-5-24-16-24-32V89Z"
        fill="#4b49ac"
      />
      <path
        d="m188 107 8 8 15-17"
        stroke="white"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
      <path
        d="M15 171h208"
        stroke="#8898d4"
        strokeWidth="3"
        strokeLinecap="round"
      />
    </svg>
  );
}
export function DashboardView() {
  const {
    cases,
    jobs,
    reviewEvents,
    allDocuments,
    allCaseFindings,
    currentUser,
    setSelectedCaseId,
    setCurrentNavTab,
  } = useApp();
  const admin = currentUser.role === "administrator";
  const {
    data: stats,
    error: statsError,
    refresh: refreshStats,
    loading,
  } = useServer<{
    counts: {
      cases: number;
      documents: number;
      findings: number;
      pending: number;
      users: number;
      reviewers: number;
      completed: number;
      historicalFindings: number;
      withdrawn: number;
      reports: number;
      reviewDecisions: number;
    };
    recentReviews?: {
      id: string;
      actor: string;
      action: string;
      timestamp: string;
    }[];
  }>(admin ? "/admin/status" : "/health");
  useEffect(() => {
    if (!admin) return;
    const timer = setInterval(() => void refreshStats(), 15000);
    return () => clearInterval(timer);
  }, [admin, refreshStats]);
  const countsAdmin = admin ? stats?.counts : undefined;
  const pending =
    countsAdmin?.pending ??
    allCaseFindings.filter((f) =>
      ["unreviewed", "requires_clarification"].includes(f.reviewStatus),
    ).length;
  const reviewed = (countsAdmin?.findings ?? allCaseFindings.length) - pending;
  const cards = [
    {
      label: "Total clinical cases",
      value: admin ? (countsAdmin?.cases ?? "—") : cases.length,
      icon: FolderOpen,
      note: "Authorized cases / aggregate",
    },
    {
      label: "Processed documents",
      value: admin
        ? (countsAdmin?.documents ?? "—")
        : allDocuments.filter((d) => d.processingState === "indexed").length,
      icon: FileText,
      note: "Processed records",
    },
    {
      label: "Unresolved findings",
      value: admin && !countsAdmin ? "—" : pending,
      icon: Clock,
      note: "Awaiting a decision",
    },
    {
      label: "Discrepancy findings",
      value: admin ? (countsAdmin?.findings ?? "—") : allCaseFindings.length,
      icon: AlertCircle,
      note: "Potential differences",
    },
  ];
  const counts = ["queued", "running", "completed", "failed"].map((s) => ({
    s,
    n: jobs.filter((j) => j.status === s).length,
  }));
  const max = Math.max(1, ...counts.map((c) => c.n));
  const reviewPercent =
    (countsAdmin?.findings ?? allCaseFindings.length)
      ? Math.round(
          (reviewed / (countsAdmin?.findings ?? allCaseFindings.length)) * 100,
        )
      : 0;
  return (
    <div className="content-page sky-dashboard">
      <header className="page-heading dashboard-heading">
        <div>
          <h1>Welcome, {currentUser.name.split(" ")[0]}</h1>
          <p>
            {admin
              ? "Monitor system operations and clinical review activity."
              : "Manage your clinical cases and review document evidence."}
          </p>
        </div>
        <div className="dashboard-meta">
          <span className="session-tag">
            <span /> Local deployment
          </span>
          <span>
            {new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
              new Date(),
            )}
          </span>
        </div>
      </header>
      {admin && statsError && (
        <div className="auth-error" role="alert">
          Operational metrics unavailable: {statsError}
          <button className="text-action" onClick={() => void refreshStats()}>
            Retry
          </button>
        </div>
      )}
      <div className="sky-overview">
        <section className="sky-hero">
          <div className="hero-copy">
            <span className="eyebrow">
              {admin ? "Operations overview" : "Clinical review"}
            </span>
            <h2>{admin ? "System overview" : "Your review workspace"}</h2>
            <p>
              {admin
                ? "Manage reviewer accounts and inspect processing activity."
                : "Open a case to verify findings against the original source records."}
            </p>
            <button
              className="df-button primary"
              onClick={() => setCurrentNavTab(admin ? "users" : "cases")}
            >
              {admin ? "Manage users" : "Open clinical cases"}{" "}
              <ArrowRight size={16} />
            </button>
          </div>
          <ClinicalIllustration />
        </section>
        <div className="sky-kpis">
          {cards.map((c, i) => (
            <section key={c.label} className={"sky-kpi kpi-" + i}>
              <div>
                {c.label}
                <c.icon size={19} />
              </div>
              <strong aria-busy={admin && loading && !countsAdmin}>
                {c.value}
              </strong>
              <small>{c.note}</small>
            </section>
          ))}
        </div>
      </div>
      {admin && countsAdmin && (
        <section className="surface-panel padded-panel">
          <h2>Historical and operational totals</h2>
          <div className="metric-grid">
            {[
              ["Total users", countsAdmin.users],
              ["Active reviewers", countsAdmin.reviewers],
              ["Completed cases", countsAdmin.completed],
              ["In-progress / new", countsAdmin.cases - countsAdmin.completed],
              ["Finalized reports", countsAdmin.reports],
              ["Historical findings", countsAdmin.historicalFindings],
              ["Review decisions", countsAdmin.reviewDecisions],
              ["Withdrawn documents", countsAdmin.withdrawn],
            ].map(([label, value]) => (
              <div className="metric-panel" key={label}>
                <p>{label}</p>
                <strong>{value}</strong>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="compare-grid dashboard-charts">
        <section className="surface-panel padded-panel">
          <div className="chart-heading">
            <div>
              <h2>Document processing</h2>
              <p>Job status distribution</p>
            </div>
            <span className="chart-count">{jobs.length} jobs</span>
          </div>
          <svg
            className="job-chart"
            viewBox="0 0 420 172"
            role="img"
            aria-label={counts.map((c) => `${c.s}: ${c.n}`).join(", ")}
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <g key={i}>
                <path d={`M30 ${12 + i * 32}H410`} stroke="#e8eaf2" />
                <text
                  x="23"
                  y={16 + i * 32}
                  textAnchor="end"
                  fill="#707488"
                  fontSize="10"
                >
                  {Math.round(((max * (4 - i)) / 4) * 10) / 10}
                </text>
              </g>
            ))}
            {counts.map((c, i) => (
              <g key={c.s}>
                <rect
                  x={55 + i * 93}
                  y={140 - (c.n / max) * 128}
                  width="48"
                  height={(c.n / max) * 128}
                  rx="4"
                  fill={["#7DA0FA", "#7978E9", "#4B49AC", "#F3797E"][i]}
                />
                <text
                  x={79 + i * 93}
                  y={Math.max(10, 132 - (c.n / max) * 128)}
                  textAnchor="middle"
                  fill="#45465c"
                  fontSize="11"
                >
                  {c.n}
                </text>
                <text
                  x={79 + i * 93}
                  y="159"
                  textAnchor="middle"
                  fill="#626579"
                  fontSize="10"
                >
                  {c.s}
                </text>
              </g>
            ))}
          </svg>
        </section>
        <section className="surface-panel padded-panel">
          <div className="chart-heading">
            <div>
              <h2>Audit performance</h2>
              <p>Current finding review status</p>
            </div>
            <span className="chart-count">
              {countsAdmin?.findings ?? allCaseFindings.length} findings
            </span>
          </div>
          {admin && !countsAdmin ? (
            <div className="empty-panel">
              {loading
                ? "Loading review metrics…"
                : "Review metrics unavailable."}
            </div>
          ) : (
            <div className="audit-chart">
              <svg
                viewBox="0 0 140 140"
                role="img"
                aria-label={
                  (countsAdmin?.findings ?? allCaseFindings.length)
                    ? `${reviewPercent}% resolved`
                    : "No active findings; review percentage not applicable"
                }
              >
                <circle
                  cx="70"
                  cy="70"
                  r="51"
                  fill="none"
                  stroke="#e9ecfa"
                  strokeWidth="17"
                />
                <circle
                  cx="70"
                  cy="70"
                  r="51"
                  fill="none"
                  stroke="#4b49ac"
                  strokeWidth="17"
                  pathLength="100"
                  strokeDasharray={`${reviewPercent} 100`}
                  transform="rotate(-90 70 70)"
                />
                <text
                  x="70"
                  y="72"
                  fontSize="25"
                  fill="#343268"
                  textAnchor="middle"
                  fontWeight="600"
                >
                  {(countsAdmin?.findings ?? allCaseFindings.length)
                    ? `${reviewPercent}%`
                    : "N/A"}
                </text>
                <text
                  x="70"
                  y="88"
                  fontSize="11"
                  fill="#626579"
                  textAnchor="middle"
                >
                  {(countsAdmin?.findings ?? allCaseFindings.length)
                    ? "resolved"
                    : "no findings"}
                </text>
              </svg>
              <div className="chart-legend">
                <div>
                  <i style={{ background: "#4B49AC" }} />
                  <span>Resolved</span>
                  <strong>{reviewed}</strong>
                </div>
                <div>
                  <i style={{ background: "#E9ECFA" }} />
                  <span>Unresolved</span>
                  <strong>{pending}</strong>
                </div>
                <small>Documentation findings, not diagnoses.</small>
              </div>
            </div>
          )}
        </section>
      </div>
      <section className="surface-panel">
        <div className="panel-heading">
          <div>
            <h2>Quick actions</h2>
            <p>Continue your work</p>
          </div>
        </div>
        <div className="quick-actions">
          {(admin
            ? [
                { label: "Users & roles", icon: Users, tab: "users" as const },
                {
                  label: "Processing jobs",
                  icon: Activity,
                  tab: "jobs" as const,
                },
                {
                  label: "System monitoring",
                  icon: ShieldCheck,
                  tab: "health" as const,
                },
              ]
            : [
                {
                  label: "Clinical cases",
                  icon: FolderOpen,
                  tab: "cases" as const,
                },
                {
                  label: "Upload documents",
                  icon: UploadCloud,
                  tab: "upload" as const,
                },
                {
                  label: "Search evidence",
                  icon: Search,
                  tab: "search_rag" as const,
                },
              ]
          ).map((x) => (
            <button
              key={x.tab}
              className="quick-action"
              onClick={() => setCurrentNavTab(x.tab)}
            >
              <span>
                <x.icon size={20} />
              </span>
              {x.label}
              <ArrowRight size={15} />
            </button>
          ))}
        </div>
      </section>
      <section className="surface-panel">
        <div className="panel-heading">
          <div>
            <h2>
              {admin ? "Recent processing jobs" : "Recent clinical cases"}
            </h2>
            <p>Persistent local records</p>
          </div>
          <button
            className="df-button"
            onClick={() => setCurrentNavTab(admin ? "jobs" : "cases")}
          >
            View all <ArrowRight size={16} />
          </button>
        </div>
        {(admin ? jobs.length : cases.length) === 0 && (
          <div className="empty-panel">
            <FolderOpen size={25} />
            <p>
              {admin
                ? "No processing jobs yet."
                : "No cases yet. Create a synthetic case to begin."}
            </p>
          </div>
        )}
        {admin
          ? jobs.slice(0, 5).map((j) => (
              <div className="activity-row" key={j.id}>
                <FileText size={18} />
                <div>
                  <strong>{j.taskName}</strong>
                  <p>{j.caseCode}</p>
                </div>
                <span className="status-chip">{j.status}</span>
              </div>
            ))
          : cases.slice(0, 5).map((c) => (
              <article className="case-row" key={c.id}>
                <div className="case-row-title">
                  <span className="eyebrow">{c.caseCode}</span>
                  <h3>{c.patientPseudonym}</h3>
                  <p>{c.primaryDiagnosis}</p>
                </div>
                <div className="case-row-progress">
                  <span>
                    {c.resolvedCount}/{c.discrepancyCount} reviewed
                  </span>
                  <progress
                    value={c.resolvedCount}
                    max={Math.max(1, c.discrepancyCount)}
                  />
                </div>
                <button
                  className="df-button"
                  onClick={() => {
                    setSelectedCaseId(c.id);
                    setCurrentNavTab("review");
                  }}
                >
                  Open case <ArrowRight size={16} />
                </button>
              </article>
            ))}
      </section>
      <section className="surface-panel">
        <div className="panel-heading">
          <div>
            <h2>Recent review activity</h2>
            <p>Recorded review history</p>
          </div>
          {admin && (
            <button
              className="df-button"
              onClick={() => setCurrentNavTab("audit_log")}
            >
              View logs
            </button>
          )}
        </div>
        {admin &&
          stats?.recentReviews?.map((e) => (
            <div className="activity-row" key={e.id}>
              <FileText size={18} />
              <div>
                <strong>{e.actor}</strong>
                <p>{e.action.replaceAll("_", " ")}</p>
              </div>
              <small>{new Date(e.timestamp).toLocaleString()}</small>
            </div>
          ))}
        {reviewEvents.length === 0 &&
          (!admin || !stats?.recentReviews?.length) && (
            <div className="empty-panel">
              <p>
                {admin
                  ? "Open audit logs for system-wide events."
                  : "No review decisions recorded yet."}
              </p>
            </div>
          )}
        {reviewEvents.slice(0, 4).map((e) => (
          <div className="activity-row" key={e.id}>
            <FileText size={18} />
            <div>
              <strong>{e.userName}</strong>
              <p>{e.comment}</p>
            </div>
            <small>{e.timestamp}</small>
          </div>
        ))}
      </section>
    </div>
  );
}
