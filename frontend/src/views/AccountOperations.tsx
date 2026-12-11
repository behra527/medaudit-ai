import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { Table, Notice } from "./PortalViews";
import { useServer } from "../lib/useServer";
import { useApp } from "../context/AppContext";
type Assignment = {
  id: string;
  code: string;
  status: string;
  ownerId: string;
  ownerName: string;
};
type Reviewer = { id: string; name: string; role: string; active: boolean };
export function CaseAssignments() {
  const { data, error, refresh } = useServer<Assignment[]>("/admin/cases");
  const { data: users, refresh: refreshUsers } =
    useServer<Reviewer[]>("/users");
  const [q, setQ] = useState("");
  const [choice, setChoice] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const rows = (data || []).filter((c) =>
    `${c.code} ${c.ownerName} ${c.status}`
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  return (
    <section className="surface-panel padded-panel assignment-panel">
      <div className="panel-heading">
        <div>
          <h2>Case assignments</h2>
          <p>
            Transfer case access to an active reviewer. Original review history
            is retained.
          </p>
        </div>
        <button
          className="df-button"
          onClick={() => {
            void refresh();
            void refreshUsers();
          }}
        >
          Refresh
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
      {message && <div role="status">{message}</div>}
      <label className="search-control">
        <input
          aria-label="Search assignments"
          placeholder="Search case or reviewer"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </label>
      <Table
        headers={[
          "Case code",
          "Status",
          "Current reviewer",
          "Assign to",
          "Action",
        ]}
        rows={rows.map((c) => [
          c.code,
          c.status,
          c.ownerName,
          <select
            aria-label={"Assign " + c.code}
            value={choice[c.id] || ""}
            onChange={(e) =>
              setChoice((x) => ({ ...x, [c.id]: e.target.value }))
            }
          >
            <option value="">Select reviewer</option>
            {(users || [])
              .filter(
                (u) =>
                  u.active &&
                  u.role === "clinical_reviewer" &&
                  u.id !== c.ownerId,
              )
              .map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
          </select>,
          <button
            className="df-button"
            disabled={!choice[c.id] || !!busy}
            onClick={async () => {
              if (
                !window.confirm(
                  "Transfer this case and revoke the previous reviewer’s access?",
                )
              )
                return;
              setBusy(c.id);
              try {
                await api("/admin/cases/" + c.id + "/assignment", "PATCH", {
                  reviewer_id: choice[c.id],
                });
                setChoice((x) => ({ ...x, [c.id]: "" }));
                setMessage("Case reassigned.");
                await refresh();
              } catch (e) {
                setMessage(String(e));
              } finally {
                setBusy("");
              }
            }}
          >
            Transfer
          </button>,
        ])}
      />
    </section>
  );
}
export function ProfileOperations() {
  const { currentUser } = useApp();
  const [name, setName] = useState(currentUser.name);
  const [department, setDepartment] = useState(currentUser.department);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const { data, error, refresh } =
    useServer<{ id: string; expires: string; current: boolean }[]>(
      "/auth/sessions",
    );
  return (
    <>
      <form
        className="sky-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api("/auth/me", "PATCH", { name, department });
            window.location.reload();
          } catch (e) {
            setMessage(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Name
          <input
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          Department
          <input
            maxLength={100}
            value={department}
            onChange={(e) => setDepartment(e.target.value)}
          />
        </label>
        <button className="df-button primary" disabled={busy}>
          Save profile
        </button>
      </form>
      <h3>Active sessions</h3>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      <Table
        headers={["Session", "Expires", "Action"]}
        rows={(data || []).map((t) => [
          t.current ? "This browser" : "Other session",
          new Date(t.expires).toLocaleString(),
          t.current ? (
            "Current"
          ) : (
            <button
              className="df-button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await api("/auth/sessions/" + t.id, "DELETE");
                  setMessage("Session revoked.");
                  await refresh();
                } catch (e) {
                  setMessage(String(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Revoke
            </button>
          ),
        ])}
      />
      <button
        className="df-button"
        disabled={busy || !(data || []).some((t) => !t.current)}
        onClick={async () => {
          setBusy(true);
          try {
            await api("/auth/sessions/others", "DELETE");
            setMessage("Other sessions revoked.");
            await refresh();
          } catch (e) {
            setMessage(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        Sign out other sessions
      </button>
    </>
  );
}
type Settings = {
  uploadLimitMB: number;
  sessionHours: number;
  model: string;
  embeddingModel: string;
  syntheticOnly: boolean;
};
export function RuntimeSettings({
  settings,
  refresh,
}: {
  settings: Settings;
  refresh: () => Promise<void>;
}) {
  const [limit, setLimit] = useState(settings.uploadLimitMB);
  const [hours, setHours] = useState(settings.sessionHours);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    setLimit(settings.uploadLimitMB);
    setHours(settings.sessionHours);
  }, [settings.uploadLimitMB, settings.sessionHours]);
  return (
    <section className="surface-panel padded-panel">
      <h2>Runtime limits</h2>
      <form
        className="sky-form settings-form"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api("/admin/settings", "PATCH", {
              uploadLimitMB: limit,
              sessionHours: hours,
            });
            setMessage(
              "Settings saved. Session duration applies to new sign-ins.",
            );
            await refresh();
          } catch (e) {
            setMessage(String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        <label>
          Maximum upload size (MB)
          <input
            type="number"
            min={1}
            max={15}
            required
            value={limit}
            onChange={(e) => setLimit(Number(e.target.value))}
          />
        </label>
        <label>
          New session duration (hours)
          <input
            type="number"
            min={1}
            max={24}
            required
            value={hours}
            onChange={(e) => setHours(Number(e.target.value))}
          />
        </label>
        <button className="df-button primary" disabled={busy}>
          {busy ? "Saving…" : "Save runtime limits"}
        </button>
      </form>
      {message && <p role="status">{message}</p>}
      <h3>Local model configuration</h3>
      <Table
        headers={["Setting", "Value"]}
        rows={[
          ["Local LLM", settings.model],
          ["Embedding model", settings.embeddingModel],
          ["Synthetic records only", String(settings.syntheticOnly)],
        ]}
      />
      <Notice>
        Model tags are operator-managed in the backend environment. No cloud
        models are supported.
      </Notice>
    </section>
  );
}
