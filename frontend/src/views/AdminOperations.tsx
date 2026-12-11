import {
  AuditExplorer,
  EvaluationRuns,
  ResourceMonitoring,
  ModelDiagnostics,
} from "./AdvancedOperations";
import { useState } from "react";
import { api } from "../lib/api";
import { Page, Table, Notice } from "./PortalViews";
import { useServer } from "../lib/useServer";
export { useServer } from "../lib/useServer";
import { RuntimeSettings } from "./AccountOperations";
const canon = (tag: string) => (tag.includes(":") ? tag : tag + ":latest");
type Status = {
  probe?: { llm?: boolean; embedding?: boolean; timestamp?: string };
  database: string;
  ollama: string;
  models: string[];
  configuredModel: string;
  embeddingModel: string;
  queued: number;
  storage: string;
  counts: {
    cases: number;
    documents: number;
    findings: number;
    pending: number;
  };
};
export function AdminOperations({
  kind,
}: {
  kind: "models" | "evaluation" | "backup" | "settings" | "health" | "audit";
}) {
  const path = kind === "health" ? "status" : kind;
  const { data, error, refresh } = useServer<unknown>("/admin/" + path);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const titles = {
    models: "AI Model Registry",
    evaluation: "AI Evaluation",
    backup: "Backup & Recovery",
    settings: "Settings",
    health: "System Monitoring",
    audit: "Audit Logs",
  };
  const backup = async () => {
    if (
      !window.confirm(
        "Create a local backup containing synthetic records and credential hashes?",
      )
    )
      return;
    setBusy(true);
    try {
      const r = await api<{ filename: string }>("/admin/backup", "POST");
      setMessage("Backup saved locally: " + r.filename);
      await refresh();
    } catch (e) {
      setMessage(String(e));
    } finally {
      setBusy(false);
    }
  };
  if (kind === "audit")
    return (
      <Page
        title="Audit Logs"
        description="Filter and export traceable operational events."
      >
        <AuditExplorer />
      </Page>
    );
  if (kind === "evaluation")
    return (
      <Page
        title="AI Evaluation"
        description="Run and inspect synthetic regression evaluation."
      >
        <EvaluationRuns />
      </Page>
    );
  return (
    <Page
      title={titles[kind]}
      description="Local backend operations and measured status."
      action={
        <button className="df-button" onClick={() => void refresh()}>
          Refresh
        </button>
      }
    >
      {error && <Notice>{error}</Notice>}
      {message && <Notice>{message}</Notice>}
      {data === null && !error && (
        <div className="empty-panel">Loading server data…</div>
      )}
      {data !== null && kind === "models" && (
        <>
          <Notice>
            Local registry records from the server. Availability is not proof of
            successful inference. Configure model tags on the local host.
          </Notice>
          <Table
            headers={[
              "Model tag",
              "Purpose",
              "Runtime",
              "Configured at",
              "Availability",
            ]}
            rows={(
              data as {
                tag: string;
                kind: string;
                runtime: string;
                configuredAt: string;
                available: boolean;
              }[]
            ).map((m) => [
              m.tag,
              m.kind,
              m.runtime,
              m.configuredAt,
              <span
                className={
                  "account-status " + (m.available ? "active" : "inactive")
                }
              >
                {m.available ? "Installed" : "Unavailable"}
              </span>,
            ])}
          />
        </>
      )}
      {kind === "models" && <ModelDiagnostics />}
      {kind === "health" && <ResourceMonitoring />}
      {data !== null &&
        kind === "health" &&
        (() => {
          const d = data as Status;
          return (
            <>
              <div className="metric-grid">
                {[
                  ["Database", d.database],
                  ["Ollama", d.ollama],
                  ["Queued jobs", String(d.queued)],
                ].map(([k, v]) => (
                  <div className="metric-panel" key={k}>
                    <p>{k}</p>
                    <strong>{v}</strong>
                  </div>
                ))}
              </div>
              <Table
                headers={["Model", "Purpose", "Status"]}
                rows={[
                  [
                    d.configuredModel,
                    "Evidence selection",
                    d.models.some((m) => canon(m) === canon(d.configuredModel))
                      ? d.probe?.llm
                        ? "Installed · last probe passed"
                        : "Installed"
                      : "Not reported",
                  ],
                  [
                    d.embeddingModel,
                    "Semantic embeddings",
                    d.models.some((m) => canon(m) === canon(d.embeddingModel))
                      ? d.probe?.embedding
                        ? "Installed · last probe passed"
                        : "Installed"
                      : "Not reported",
                  ],
                  ...d.models
                    .filter(
                      (m) =>
                        ![d.configuredModel, d.embeddingModel]
                          .map(canon)
                          .includes(canon(m)),
                    )
                    .map((m) => [m, "Local model", "Installed"]),
                ]}
              />
              <Notice>
                Installed does not mean inference has been validated. Models are
                configured in backend environment settings.
              </Notice>
            </>
          );
        })()}
      {data !== null && kind === "backup" && (
        <>
          <Notice>
            Backups are stored in the server data/backups folder. Restore
            requires stopping the application and running the documented
            operator command against an empty database.
          </Notice>
          <button
            className="df-button primary"
            disabled={busy}
            onClick={() => void backup()}
          >
            {busy ? "Creating backup…" : "Create backup"}
          </button>
          <Table
            headers={["File", "Created", "Integrity"]}
            rows={(
              data as { id: string; filename: string; timestamp: string }[]
            ).map((r) => [
              r.filename,
              r.timestamp,
              <button
                className="df-button"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  try {
                    await api("/admin/backup/" + r.id + "/verify", "POST");
                    setMessage("Backup integrity verified: " + r.filename);
                  } catch (e) {
                    setMessage(String(e));
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                Verify
              </button>,
            ])}
          />
        </>
      )}
      {data !== null && kind === "settings" && (
        <>
          <RuntimeSettings
            settings={
              data as {
                uploadLimitMB: number;
                sessionHours: number;
                model: string;
                embeddingModel: string;
                syntheticOnly: boolean;
              }
            }
            refresh={refresh}
          />
        </>
      )}
    </Page>
  );
}
