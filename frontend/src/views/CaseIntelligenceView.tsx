import { useEffect, useState } from "react";
import { CalendarDays, FileText, RefreshCw, ShieldCheck } from "lucide-react";
import { useApp } from "../context/AppContext";
import { api } from "../lib/api";
import type { SourceSpan } from "../types";
import { Page } from "./PortalViews";
import { Modal } from "../components/ui/Modal";
import { DocumentViewer } from "../components/clinical/DocumentViewer";
import "../styles/intelligence.css";
type Item = { text: string; sources: SourceSpan[] };
type Entry = Item & { date: string | null; kind: string };
type Overview = {
  method: string;
  revision: string;
  activeDocuments: number;
  pendingOcrDocumentIds: string[];
  timeline: Entry[];
  sections: { title: string; items: Item[] }[];
  truncated: boolean;
};
export function CaseIntelligenceView({
  mode,
}: {
  mode: "timeline" | "summary";
}) {
  const {
    selectedCaseId,
    selectedCase,
    documents,
    setActiveDocType,
    setActiveSpanHighlight,
  } = useApp();
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [preview, setPreview] = useState(false);
  const [filter, setFilter] = useState("");
  const revision = JSON.stringify(
    documents.map((d) => [
      d.id,
      d.processingState,
      d.version,
      d.ocrReview?.reviewedAt,
    ]),
  );
  useEffect(() => {
    let ignore = false;
    setLoading(true);
    setError("");
    setData(null);
    api<Overview>("/cases/" + selectedCaseId + "/intelligence")
      .then((d) => {
        if (!ignore) setData(d);
      })
      .catch((e) => {
        if (!ignore) setError(String(e));
      })
      .finally(() => {
        if (!ignore) setLoading(false);
      });
    return () => {
      ignore = true;
    };
  }, [selectedCaseId, revision, reload]);
  const sources = (item: Item) => (
    <div className="intel-sources">
      {item.sources.map((s) => (
        <button
          className="intel-source"
          key={s.id}
          title={s.documentTitle}
          onClick={() => {
            setActiveDocType(s.documentId);
            setActiveSpanHighlight(s);
            setPreview(true);
          }}
        >
          <FileText size={14} />
          {s.documentTitle} · p.{s.page}
          {documents
            .find((d) => d.id === s.documentId)
            ?.ocrPages?.some((p) => p.page === s.page)
            ? " · OCR"
            : ""}
        </button>
      ))}
    </div>
  );
  const matches = (s: string) =>
    s.toLowerCase().includes(filter.trim().toLowerCase());
  return (
    <Page
      title={mode === "timeline" ? "Patient Timeline" : "Case Summary"}
      description={
        mode === "timeline"
          ? "Chronological evidence using explicitly recorded dates, not inferred clinical events."
          : "Local extractive summary grouped by recorded evidence. No generated clinical conclusions."
      }
      action={
        <button
          className="df-button"
          onClick={() => setReload((n) => n + 1)}
          disabled={loading}
        >
          <RefreshCw size={15} /> Refresh
        </button>
      }
    >
      <div className="intel-banner">
        <ShieldCheck size={22} />
        <div>
          <strong>{selectedCase.caseCode} · Synthetic evidence only</strong>
          <p>
            Active indexed sources only. Conflicting statements are retained,
            and OCR text requires source comparison.
          </p>
        </div>
      </div>
      {loading && (
        <div className="surface-panel" role="status">
          Loading case evidence…
        </div>
      )}
      {error && (
        <p role="alert" className="auth-error">
          {error}
        </p>
      )}
      {data && (
        <>
          <div className="intel-metrics">
            <div className="surface-panel">
              <small>Active source documents</small>
              <strong>{data.activeDocuments}</strong>
            </div>
            <div className="surface-panel">
              <small>Recorded timeline entries</small>
              <strong>{data.timeline.length}</strong>
            </div>
            <div className="surface-panel">
              <small>OCR documents pending comparison</small>
              <strong>{data.pendingOcrDocumentIds.length}</strong>
            </div>
          </div>
          <div className="intel-tools">
            <input
              aria-label="Filter evidence"
              placeholder="Filter recorded evidence…"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
            <small>{data.method}</small>
          </div>
          {!!data.pendingOcrDocumentIds.length && (
            <div role="status" className="ocr-review-panel">
              Some OCR sources have not been compared with the original. Verify
              them before finalizing.
            </div>
          )}
          {data.truncated && (
            <p role="status">
              Evidence display is bounded; some entries are not shown. Consult
              the source documents for completeness.
            </p>
          )}
          {mode === "timeline" ? (
            <div className="intel-timeline">
              {data.timeline
                .filter((e) =>
                  matches(e.text + " " + e.kind + " " + (e.date || "undated")),
                )
                .map((e, i) => (
                  <article className="surface-panel intel-event" key={i}>
                    <div className="intel-event-date">
                      <CalendarDays size={17} />
                      {e.date || "Date not established"}
                    </div>
                    <div>
                      <small>{e.kind}</small>
                      <h3>{e.text}</h3>
                      {sources(e)}
                    </div>
                  </article>
                ))}
            </div>
          ) : (
            <div className="intel-summary">
              {data.sections
                .map((g) => ({
                  title: g.title,
                  items: g.items.filter((i) => matches(g.title + " " + i.text)),
                }))
                .filter((g) => g.items.length)
                .map((g) => (
                  <section
                    className="surface-panel intel-section"
                    key={g.title}
                  >
                    <h2>{g.title}</h2>
                    {g.items.map((i, n) => (
                      <div className="intel-item" key={n}>
                        <p>{i.text}</p>
                        {sources(i)}
                      </div>
                    ))}
                  </section>
                ))}
            </div>
          )}
          {!(mode === "timeline"
            ? data.timeline.filter((e) =>
                matches(e.text + " " + e.kind + " " + (e.date || "undated")),
              ).length
            : data.sections.some((g) =>
                g.items.some((i) => matches(g.title + " " + i.text)),
              )) && (
            <div className="surface-panel empty-panel">
              No matching recorded evidence.
            </div>
          )}
        </>
      )}
      <Modal
        title="Source evidence"
        isOpen={preview}
        onClose={() => setPreview(false)}
        maxWidth="max-w-5xl"
      >
        <DocumentViewer />
      </Modal>
    </Page>
  );
}
