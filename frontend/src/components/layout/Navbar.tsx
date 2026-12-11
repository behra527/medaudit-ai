import { ProfileOperations } from "../../views/AccountOperations";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Modal } from "../ui/Modal";
import { useApp } from "../../context/AppContext";
import { navLabel } from "../../lib/navigation";
import { ShieldCheck, Menu, Search, Bell, ChevronDown } from "lucide-react";
export function Navbar({
  onToggle,
  onExit,
}: {
  onToggle: () => void;
  onExit: () => void;
}) {
  const {
    currentUser,
    cases,
    selectedCaseId,
    setSelectedCaseId,
    currentNavTab,
    setCurrentNavTab,
    jobs,
    findings,
    inbox: sharedInbox,
  } = useApp();
  const [menu, setMenu] = useState<"profile" | "notifications" | null>(null);
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    const outside = (e: MouseEvent) => {
      if (e.target instanceof Element && !e.target.closest(".header-pop"))
        setMenu(null);
    };
    document.addEventListener("keydown", dismiss);
    document.addEventListener("click", outside);
    return () => {
      document.removeEventListener("keydown", dismiss);
      document.removeEventListener("click", outside);
    };
  }, [menu]);
  const [profile, setProfile] = useState(false);
  const [change, setChange] = useState(false);
  const [old, setOld] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [recovery, setRecovery] = useState("");
  const [busy, setBusy] = useState(false);
  const admin = currentUser.role === "administrator";
  const { data: inbox, error: inboxError, refresh: refreshInbox } = sharedInbox;
  const count = inbox?.unread || 0;
  useEffect(() => {
    if (menu === "notifications") void refreshInbox();
  }, [menu, refreshInbox]);
  return (
    <header className="app-header">
      <button className="brand" onClick={() => setCurrentNavTab("dashboard")}>
        <span className="brand-mark">
          <ShieldCheck size={23} />
        </span>
        <span>
          <strong>
            MedAudit <em>AI</em>
          </strong>
          <small>Clinical document review</small>
        </span>
      </button>
      <button
        className="df-button icon-only nav-toggle"
        aria-label="Toggle sidebar"
        onClick={onToggle}
      >
        <Menu size={20} />
      </button>
      <span className="breadcrumb">
        {navLabel(currentUser.role, currentNavTab)}
      </span>
      {!admin && (
        <div className="header-case">
          <label htmlFor="active-case">Active case</label>
          <div className="select-wrap">
            <select
              id="active-case"
              value={selectedCaseId}
              onChange={(e) => setSelectedCaseId(e.target.value)}
            >
              {!cases.length && <option value="">No cases</option>}
              {cases.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.caseCode}
                </option>
              ))}
            </select>
            <ChevronDown size={14} />
          </div>
        </div>
      )}
      <div className="header-actions">
        {!admin && (
          <button
            className="df-button icon-only"
            aria-label="Search case evidence"
            onClick={() => setCurrentNavTab("search_rag")}
          >
            <Search size={18} />
          </button>
        )}
        <div className="header-pop">
          <button
            className="df-button icon-only"
            aria-label={`Notifications (${count})`}
            aria-expanded={menu === "notifications"}
            onClick={() =>
              setMenu(menu === "notifications" ? null : "notifications")
            }
          >
            <Bell size={18} />
            {count > 0 && (
              <span className="bell-dot notification-count">
                {count > 99 ? "99+" : count}
              </span>
            )}
          </button>
          {menu === "notifications" && (
            <div className="header-dropdown">
              <strong>Notifications</strong>
              <p>
                {inboxError
                  ? "Inbox unavailable"
                  : inbox
                    ? `${count} unread notifications`
                    : "Loading inbox…"}
              </p>
              {inbox?.items.slice(0, 4).map((x) => (
                <button
                  className="df-button notification-preview"
                  disabled={sharedInbox.busy}
                  key={x.id}
                  onClick={() => {
                    if (!x.read) void sharedInbox.read([x.id]).catch(() => {});
                    if (!admin) setSelectedCaseId(x.caseId);
                    setCurrentNavTab(x.target);
                    setMenu(null);
                  }}
                >
                  <strong>{x.title}</strong>
                  <small>
                    {x.caseCode} · {x.read ? "Read" : "Unread"}
                  </small>
                </button>
              ))}
              <button
                className="df-button"
                onClick={() => {
                  setCurrentNavTab("notifications");
                  setMenu(null);
                }}
              >
                Open inbox
              </button>
            </div>
          )}
        </div>
        <div className="header-pop">
          <button
            className="profile-trigger"
            aria-expanded={menu === "profile"}
            onClick={() => setMenu(menu === "profile" ? null : "profile")}
          >
            <span className="avatar">
              {currentUser.name
                .split(/\s+/)
                .map((n) => n[0])
                .slice(0, 2)
                .join("")
                .toUpperCase()}
            </span>
            <span className="profile-name">
              {currentUser.name}
              <small>{admin ? "Administrator" : "Clinical reviewer"}</small>
            </span>
            <ChevronDown size={14} />
          </button>
          {menu === "profile" && (
            <div className="header-dropdown">
              <strong>Local account</strong>
              <p>{currentUser.email}</p>
              {admin && (
                <button
                  className="df-button"
                  onClick={() => {
                    setCurrentNavTab("settings");
                    setMenu(null);
                  }}
                >
                  Settings
                </button>
              )}
              <button
                className="df-button"
                onClick={() => {
                  setMenu(null);
                  setChange(true);
                }}
              >
                Change password
              </button>
              <button
                className="df-button"
                onClick={() => {
                  setMenu(null);
                  setProfile(true);
                }}
              >
                Profile & sessions
              </button>
              <button className="df-button" onClick={onExit}>
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
      <Modal
        isOpen={profile}
        onClose={() => setProfile(false)}
        title="Profile & sessions"
      >
        <ProfileOperations />
      </Modal>
      <Modal
        isOpen={change}
        onClose={() => {
          if (recovery) {
            onExit();
            return;
          }
          setChange(false);
          setOld("");
          setPassword("");
          setError("");
        }}
        title="Change password"
      >
        {recovery ? (
          <>
            <p>
              Save this new recovery code privately. Other sessions have been
              revoked. Sign out after saving the code.
            </p>
            <pre>{recovery}</pre>
            <button className="df-button primary" onClick={onExit}>
              Sign in again
            </button>
          </>
        ) : (
          <form
            className="sky-form"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              try {
                const data = await api<{ recoveryCode: string }>(
                  "/auth/change-password",
                  "POST",
                  { current_password: old, password },
                );
                setRecovery(data.recoveryCode);
                setOld("");
                setPassword("");
              } catch (e) {
                setError(String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <label>
              Current password
              <input
                type="password"
                required
                value={old}
                onChange={(e) => setOld(e.target.value)}
              />
            </label>
            <label>
              New password
              <input
                type="password"
                required
                minLength={12}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {error && <p role="alert">{error}</p>}
            <button className="df-button primary" disabled={busy}>
              Update password
            </button>
          </form>
        )}
      </Modal>
    </header>
  );
}
