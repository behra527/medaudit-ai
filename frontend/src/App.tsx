import {
  AnalyticsView,
  NotificationsView,
  BulkProcessingView,
} from "./views/OperationsInsights";
import {
  KnowledgeRulesView,
  AuditRulesAdmin,
} from "./views/KnowledgeRulesView";
import { AgentAuditView } from "./views/AgentAuditView";
import { CaseIntelligenceView } from "./views/CaseIntelligenceView";
import { CaseJobActions } from "./views/AdvancedOperations";
import { useEffect, useState } from "react";
import { AppProvider, useApp } from "./context/AppContext";
import { Navbar } from "./components/layout/Navbar";
import { PageBoundary } from "./components/ui/PageBoundary";
import { Sidebar } from "./components/layout/Sidebar";
import { ToastContainer } from "./components/ui/Toast";
import { DashboardView } from "./views/DashboardView";
import { CaseReviewWorkspaceView } from "./views/CaseReviewWorkspaceView";
import { CasesListView } from "./views/CasesListView";
import { SemanticSearchRAGView } from "./views/SemanticSearchRAGView";
import { ProcessingQueueView } from "./views/ProcessingQueueView";
import { AdminOperations } from "./views/AdminOperations";

import {
  UploadView,
  LibraryView,
  ExtractionView,
  AssistantView,
  ComparisonView,
  ReportsView,
} from "./views/PortalViews";
import { AuthView } from "./views/AuthView";
import { CaseAssignments } from "./views/AccountOperations";
import { UserManagementView } from "./views/UserManagementView";
import type { Session } from "./lib/serverAuth";
import { api } from "./lib/api";
import { canNavigate } from "./lib/navigation";
function MainLayout({
  session,
  onExit,
}: {
  session: Session;
  onExit: () => void;
}) {
  const {
    currentNavTab: tab,
    selectedCaseId,
    currentUser,
    setCurrentNavTab,
  } = useApp();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  useEffect(() => {
    if (!mobile) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobile(false);
    };
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [mobile]);
  return (
    <div
      className={
        "app-shell " +
        (collapsed ? "sidebar-collapsed " : "") +
        (mobile ? "mobile-open" : "")
      }
    >
      <a
        className="skip-link"
        href="#main-content"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main-content")?.focus();
        }}
      >
        Skip to main content
      </a>
      <Navbar
        onToggle={() => {
          if (window.matchMedia("(max-width:760px)").matches)
            setMobile((v) => !v);
          else setCollapsed((v) => !v);
        }}
        onExit={onExit}
      />
      <div className="app-body">
        <Sidebar onNavigate={() => setMobile(false)} />
        {mobile && (
          <button
            className="mobile-backdrop"
            aria-label="Close navigation"
            onClick={() => setMobile(false)}
          />
        )}
        <main id="main-content" tabIndex={-1} className="app-main">
          <div className="demo-strip">
            LOCAL DEPLOYMENT · Synthetic records only · AI findings require
            human review
          </div>
          {!canNavigate(currentUser.role, tab) ? (
            <div className="empty-panel">Access denied.</div>
          ) : currentUser.role === "clinical_reviewer" &&
            !selectedCaseId &&
            ![
              "dashboard",
              "cases",
              "analytics",
              "notifications",
              "bulk",
            ].includes(tab) ? (
            <div className="empty-panel">
              Create a case first.
              <button
                className="df-button primary"
                onClick={() => setCurrentNavTab("cases")}
              >
                Open cases
              </button>
            </div>
          ) : (
            <PageBoundary
              key={
                tab +
                (["analytics", "notifications", "bulk"].includes(tab)
                  ? ""
                  : selectedCaseId)
              }
            >
              <div>
                {tab === "dashboard" && <DashboardView />}
                {tab === "analytics" && <AnalyticsView />}
                {tab === "notifications" && <NotificationsView />}
                {tab === "bulk" && <BulkProcessingView />}
                {["review", "findings", "evidence"].includes(tab) && (
                  <CaseReviewWorkspaceView
                    initialMode={tab === "findings" ? "matrix" : "split_chart"}
                    screenTitle={
                      tab === "findings"
                        ? "Discrepancy Findings"
                        : tab === "evidence"
                          ? "Evidence Verification"
                          : "Clinical Audit Workspace"
                    }
                  />
                )}
                {tab === "cases" && <CasesListView />}
                {tab === "upload" && <UploadView />}
                {tab === "library" && (
                  <>
                    <LibraryView />
                    <CaseJobActions />
                  </>
                )}
                {tab === "extraction" && <ExtractionView />}
                {tab === "search_rag" && <SemanticSearchRAGView />}
                {tab === "assistant" && <AssistantView />}
                {tab === "comparison" && <ComparisonView />}
                {(tab === "timeline" || tab === "summary") && (
                  <CaseIntelligenceView mode={tab} />
                )}{" "}
                {tab === "agents" && <AgentAuditView />}
                {(tab === "graph" || tab === "checks") && (
                  <KnowledgeRulesView mode={tab} />
                )}{" "}
                {tab === "rules_admin" && <AuditRulesAdmin />}
                {tab === "reports" && <ReportsView />}
                {tab === "jobs" && <ProcessingQueueView />}
                {tab === "audit_log" && <AdminOperations kind="audit" />}
                {tab === "health" && <AdminOperations kind="health" />}
                {tab === "users" && (
                  <>
                    <UserManagementView session={session} />
                    <CaseAssignments />
                  </>
                )}
                {(tab === "models" ||
                  tab === "evaluation" ||
                  tab === "backup" ||
                  tab === "settings") && <AdminOperations kind={tab} />}
              </div>
            </PageBoundary>
          )}
        </main>
      </div>
      <ToastContainer />
    </div>
  );
}
export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    const expired = () => {
      setSession(null);
      setMessage("Session expired. Sign in again.");
    };
    window.addEventListener("session-expired", expired);
    api<Session>("/auth/me")
      .then(setSession)
      .catch(() => {})
      .finally(() => setReady(true));
    return () => window.removeEventListener("session-expired", expired);
  }, []);
  const exit = () => {
    void api("/auth/logout", "POST")
      .then(() => {
        try {
          if (session) sessionStorage.removeItem("medaudit-case:" + session.id);
        } catch {}
        setSession(null);
        setMessage("Signed out.");
      })
      .catch((e) => setMessage(String(e)));
  };
  if (!ready)
    return (
      <main className="app-loading" role="status">
        <h1>Connecting to MedAudit AI</h1>
        <div className="skeleton-line" />
        <div className="skeleton-line short" />
        <p>Checking your local session…</p>
      </main>
    );
  if (!session)
    return (
      <AuthView
        onLogin={(s) => {
          setSession(s);
          setMessage("");
        }}
        message={message}
      />
    );
  return (
    <AppProvider key={session.id} currentUser={session}>
      <MainLayout session={session} onExit={exit} />
      {message && <div role="alert">{message}</div>}
    </AppProvider>
  );
}
