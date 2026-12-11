import { UserActivity } from "./AdvancedOperations";
import { useState, useEffect, type FormEvent } from "react";
import { Users, UserPlus, Search, UserCheck, UserX } from "lucide-react";
import { Page, Table } from "./PortalViews";
import { Modal } from "../components/ui/Modal";
import { PasswordField, RecoveryCode } from "./AuthView";
import {
  readAccounts,
  createAccount,
  updateAccount,
  adminResetPassword,
  type Account,
  type Session,
} from "../lib/serverAuth";
export function UserManagementView({
  session: _session,
}: {
  session: Session;
}) {
  const [activity, setActivity] = useState<Account | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const refresh = () =>
    readAccounts()
      .then(setAccounts)
      .catch((e) => setError(String(e)));
  useEffect(() => {
    void refresh();
  }, []);
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all");
  const [resetting, setResetting] = useState(false);
  const [open, setOpen] = useState(false),
    [editing, setEditing] = useState<Account | null>(null),
    [confirm, setConfirm] = useState<Account | null>(null);
  const [name, setName] = useState(""),
    [email, setEmail] = useState(""),
    [department, setDepartment] = useState(""),
    [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const begin = (a: Account | null, reset = false) => {
    setResetting(reset);
    setEditing(a);
    setName(a?.name || "");
    setEmail(a?.email || "");
    setDepartment(a?.department || "");
    setPassword("");
    setRepeat("");
    setError("");
    setCode("");
    setOpen(true);
  };
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      if (editing && resetting) {
        if (password !== repeat) throw Error("Passwords do not match.");
        setCode(await adminResetPassword(editing.id, password));
        setPassword("");
        setRepeat("");
        refresh();
      } else if (editing) {
        await updateAccount(editing.id, { name, department });
        refresh();
        setOpen(false);
      } else {
        if (password !== repeat) throw Error("Passwords do not match.");
        const result = await createAccount({
          name,
          email,
          department,
          password,
        });
        setCode(result.recoveryCode);
        setPassword("");
        setRepeat("");
        refresh();
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to save account.");
    } finally {
      setBusy(false);
    }
  }
  const rows = accounts.filter(
    (a) =>
      `${a.name} ${a.email} ${a.department} ${a.role}`
        .toLowerCase()
        .includes(q.trim().toLowerCase()) &&
      (filter === "all" ||
        (filter === "active" && a.active) ||
        (filter === "inactive" && !a.active)),
  );
  return (
    <Page
      title="Users & Roles"
      description="Register and manage local reviewer accounts."
      action={
        <button className="df-button primary" onClick={() => begin(null)}>
          <UserPlus size={17} /> Register reviewer
        </button>
      }
    >
      <div className="metric-grid">
        {[
          { label: "All accounts", value: accounts.length, icon: Users },
          {
            label: "Active accounts",
            value: accounts.filter((a) => a.active).length,
            icon: UserCheck,
          },
          {
            label: "Disabled accounts",
            value: accounts.filter((a) => !a.active).length,
            icon: UserX,
          },
        ].map((c) => (
          <section className="metric-panel" key={c.label}>
            <div>
              <c.icon size={20} />
              {c.label}
            </div>
            <strong>{c.value}</strong>
          </section>
        ))}
      </div>
      <section className="surface-panel user-filter">
        <div>
          <h2>Account directory</h2>
          <p>Server-managed local accounts.</p>
        </div>
        <div className="sky-toolbar">
          <label className="search-control">
            <Search size={17} />
            <input
              aria-label="Search users"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search name or email"
            />
          </label>
          <select
            aria-label="Account status"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Disabled</option>
          </select>
        </div>
      </section>
      {error && !open && (
        <div className="auth-error" role="alert">
          {error}
        </div>
      )}
      <Table
        headers={["User", "Department", "Role", "Status", "Created", "Actions"]}
        rows={rows.map((a) => [
          <div className="user-cell">
            <span className="avatar">{a.name.slice(0, 2).toUpperCase()}</span>
            <div>
              <strong>{a.name}</strong>
              <small>{a.email}</small>
            </div>
          </div>,
          a.department || "—",
          a.role === "administrator" ? "Administrator" : "Clinical reviewer",
          <span
            className={"account-status " + (a.active ? "active" : "inactive")}
          >
            {a.active ? "Active" : "Disabled"}
          </span>,
          new Date(a.createdAt).toLocaleDateString(),
          a.role === "administrator" ? (
            <button className="df-button" onClick={() => setActivity(a)}>
              Activity
            </button>
          ) : (
            <div className="user-actions">
              <button className="df-button" onClick={() => setActivity(a)}>
                Activity
              </button>
              <button className="df-button" onClick={() => begin(a)}>
                Edit
              </button>
              <button className="df-button" onClick={() => begin(a, true)}>
                Reset password
              </button>
              <button
                className="df-button"
                onClick={() => {
                  setError("");
                  setConfirm(a);
                }}
              >
                {a.active ? "Disable" : "Enable"}
              </button>
            </div>
          ),
        ])}
      />
      <Modal
        title={activity ? `Activity · ${activity.name}` : "User activity"}
        isOpen={!!activity}
        onClose={() => setActivity(null)}
      >
        {activity && <UserActivity id={activity.id} />}
      </Modal>
      <Modal
        title={
          resetting
            ? "Reset reviewer password"
            : editing
              ? "Edit reviewer"
              : "Register clinical reviewer"
        }
        isOpen={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
      >
        {code ? (
          <RecoveryCode code={code} onDone={() => setOpen(false)} />
        ) : (
          <form className="sky-form" onSubmit={save}>
            <label>
              Full name
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                disabled={resetting}
                required
                maxLength={100}
              />
            </label>
            <label>
              Email
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                disabled={!!editing}
              />
            </label>
            <label>
              Department
              <input
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                disabled={resetting}
                maxLength={100}
              />
            </label>
            <label>
              Role
              <input disabled value="Clinical reviewer" />
            </label>
            {(!editing || resetting) && (
              <>
                <PasswordField
                  label="Temporary password"
                  value={password}
                  onChange={setPassword}
                />
                <PasswordField
                  label="Confirm password"
                  value={repeat}
                  onChange={setRepeat}
                />
                <small>
                  Use 12 or more characters. Give the reviewer the credentials
                  and recovery code privately.
                </small>
              </>
            )}
            {error && (
              <div role="alert" className="auth-error">
                {error}
              </div>
            )}
            <button className="df-button primary" type="submit" disabled={busy}>
              {busy
                ? "Saving…"
                : resetting
                  ? "Reset password"
                  : editing
                    ? "Save changes"
                    : "Register reviewer"}
            </button>
          </form>
        )}
      </Modal>
      <Modal
        title={confirm?.active ? "Disable reviewer" : "Enable reviewer"}
        isOpen={!!confirm}
        onClose={() => setConfirm(null)}
      >
        <p>
          {confirm?.active
            ? "Disable account access and invalidate existing sessions?"
            : "Restore this reviewer’s ability to sign in?"}
        </p>
        <button
          className="df-button primary"
          onClick={async () => {
            try {
              if (confirm)
                await updateAccount(confirm.id, { active: !confirm.active });
              refresh();
            } catch (e) {
              setError(
                e instanceof Error ? e.message : "Unable to update account.",
              );
            } finally {
              setConfirm(null);
            }
          }}
        >
          Confirm {confirm?.active ? "disable" : "enable"}
        </button>
      </Modal>
    </Page>
  );
}
