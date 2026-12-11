import { useApp } from "../../context/AppContext";
import { navigationFor } from "../../lib/navigation";
import {
  LayoutDashboard,
  FileText,
  GitCompare,
  Search,
  ListFilter,
  History,
  Activity,
  ShieldCheck,
  Users,
  Brain,
  BarChart3,
  Database,
  Settings,
  FolderOpen,
  UploadCloud,
  MessageSquare,
  AlertCircle,
  CheckCircle2,
  FileDown,
} from "lucide-react";
const icons = {
  dashboard: LayoutDashboard,
  analytics: BarChart3,
  notifications: AlertCircle,
  bulk: UploadCloud,
  users: Users,
  jobs: ListFilter,
  models: Brain,
  evaluation: BarChart3,
  health: Activity,
  audit_log: History,
  backup: Database,
  settings: Settings,
  cases: FolderOpen,
  upload: UploadCloud,
  library: FileText,
  extraction: FileText,
  search_rag: Search,
  assistant: MessageSquare,
  comparison: GitCompare,
  timeline: History,
  summary: FileText,
  agents: Brain,
  graph: GitCompare,
  checks: ShieldCheck,
  rules_admin: ListFilter,
  findings: AlertCircle,
  evidence: ShieldCheck,
  review: CheckCircle2,
  reports: FileDown,
};
export function Sidebar({ onNavigate }: { onNavigate: () => void }) {
  const { currentUser, currentNavTab, setCurrentNavTab } = useApp();
  return (
    <aside className="app-sidebar">
      <nav className="side-nav" aria-label="Main navigation">
        <div className="portal-label">
          {currentUser.role === "administrator"
            ? "Administrator portal"
            : "Clinical reviewer portal"}
        </div>
        {navigationFor(currentUser.role).map((g) => (
          <section className="nav-group" key={g.label}>
            <h2>{g.label}</h2>
            {g.items.map(([id, label]) => {
              const Icon = icons[id];
              return (
                <button
                  key={id}
                  className={
                    "nav-link " + (id === currentNavTab ? "active" : "")
                  }
                  title={label}
                  aria-label={label}
                  aria-current={id === currentNavTab ? "page" : undefined}
                  onClick={() => {
                    setCurrentNavTab(id);
                    onNavigate();
                  }}
                >
                  <Icon size={18} />
                  <span>{label}</span>
                </button>
              );
            })}
          </section>
        ))}
      </nav>
      <div className="sidebar-footer">
        <div className="demo-note">
          <ShieldCheck size={18} />
          <span>
            <strong>Local deployment</strong>
            <small>Local QA · Synthetic records only</small>
          </span>
        </div>
      </div>
    </aside>
  );
}
