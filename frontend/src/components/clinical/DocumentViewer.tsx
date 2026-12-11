import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Download,
  Copy,
  Check,
  ChevronLeft,
  ChevronRight,
  Minus,
  Plus,
  Maximize2,
  AlertCircle,
} from "lucide-react";
import { useApp } from "../../context/AppContext";
import { ProcessingBadge } from "../ui/Badge";
import { api } from "../../lib/api";
import { evidenceParts } from "../../lib/evidence";
/** Only the active original is fetched. Never download every file when switching cases. */
export function DocumentViewer() {
  const {
    documents,
    activeDocType,
    setActiveDocType,
    activeSpanHighlight,
    setActiveSpanHighlight,
    selectedCase,
    refresh,
  } = useApp();
  const doc =
    documents.find((d) => d.id === activeDocType) ||
    documents.find((d) => d.type === activeDocType) ||
    documents[0];
  const span =
    activeSpanHighlight?.documentId === doc?.id ? activeSpanHighlight : null;
  const [view, setView] = useState<"text" | "original">("text");
  const [zoom, setZoom] = useState(100);
  const [page, setPage] = useState(1);
  const [copied, setCopied] = useState(false);
  const [retry, setRetry] = useState(0);
  const [original, setOriginal] = useState<{
    id: string;
    url: string;
    pdf: boolean;
    image: boolean;
  } | null>(null);
  const [failure, setFailure] = useState("");
  const [loading, setLoading] = useState(false);
  const mark = useRef<HTMLElement>(null);
  const [ocrBusy, setOcrBusy] = useState(false);
  const [ocrNotes, setOcrNotes] = useState("");
  const [ocrChecked, setOcrChecked] = useState(false);
  const docId = doc?.id || "";
  useEffect(() => {
    setView("text");
    setPage(1);
    setCopied(false);
    setZoom(100);
    setOcrNotes("");
    setOcrChecked(false);
  }, [docId]);
  useEffect(() => {
    if (span) {
      setPage(Math.max(1, span.page));
      setView("text");
    }
  }, [span?.id]);
  useEffect(() => {
    if (view === "text" && span)
      mark.current?.scrollIntoView({ block: "nearest", behavior: "auto" });
  }, [view, span?.id, docId]);
  useEffect(() => {
    if (!docId || view !== "original") return;
    const controller = new AbortController();
    let url = "";
    setOriginal(null);
    setFailure("");
    setLoading(true);
    void (async () => {
      try {
        const r = await fetch(
          "/api/documents/" + encodeURIComponent(docId) + "/original",
          { signal: controller.signal, credentials: "same-origin" },
        );
        if (r.status === 401)
          window.dispatchEvent(new Event("session-expired"));
        if (!r.ok) throw Error(`Original unavailable (${r.status}).`);
        const b = await r.blob();
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(b);
        setOriginal({
          id: docId,
          url,
          pdf: b.type === "application/pdf",
          image: ["image/png", "image/jpeg"].includes(b.type),
        });
      } catch (e) {
        if (!controller.signal.aborted) setFailure(String(e));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [docId, view, retry]);
  async function download() {
    if (!doc) return;
    setFailure("");
    try {
      const r = await fetch(
        "/api/documents/" + encodeURIComponent(doc.id) + "/original",
        { credentials: "same-origin" },
      );
      if (r.status === 401) window.dispatchEvent(new Event("session-expired"));
      if (!r.ok) throw Error(`Download unavailable (${r.status}).`);
      const blob = await r.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download =
        doc.title +
        (/\.(pdf|txt|png|jpe?g)$/i.test(doc.title)
          ? ""
          : blob.type === "application/pdf"
            ? ".pdf"
            : ".txt");
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setFailure(String(e));
    }
  }
  if (!doc)
    return (
      <section className="surface-panel viewer-empty">
        <FileText size={36} />
        <h3>No documents in this case</h3>
        <p>Upload a clinical document to begin reviewing source evidence.</p>
      </section>
    );
  const parts = span ? evidenceParts(doc.content, span) : null;
  const pages = Math.max(1, doc.pageCount || 1);
  const currentPage = Math.min(page, pages);
  const displayOriginal = original?.id === docId ? original : null;
  return (
    <section
      className="surface-panel document-viewer"
      aria-label="Clinical document viewer"
    >
      <header className="viewer-header">
        <div className="viewer-title">
          <span className="file-symbol">
            <FileText size={20} />
          </span>
          <div>
            <h3>{doc.title}</h3>
            <p>
              Version {doc.version || 1} · {doc.pageCount || "Unknown"} pages
            </p>
          </div>
        </div>
        {doc.supersededByDocumentId ? (
          <span>Superseded</span>
        ) : (
          <ProcessingBadge state={doc.processingState} />
        )}
      </header>
      <div className="viewer-document-select">
        <label htmlFor="viewer-document">Source document</label>
        <select
          id="viewer-document"
          value={doc.id}
          onChange={(e) => {
            setActiveSpanHighlight(null);
            setActiveDocType(e.target.value);
          }}
        >
          {documents.map((d) => (
            <option key={d.id} value={d.id}>
              {d.title} · v{d.version || 1}
            </option>
          ))}
        </select>
      </div>
      <div className="viewer-toolbar">
        <div className="view-switch" aria-label="Document view">
          <button
            aria-pressed={view === "text"}
            onClick={() => setView("text")}
          >
            Extracted text
          </button>
          <button
            aria-pressed={view === "original"}
            onClick={() => setView("original")}
          >
            Original file
          </button>
        </div>
        <button
          className="df-button icon-only"
          aria-label="Download original document"
          title="Download original"
          onClick={() => void download()}
        >
          <Download size={17} />
        </button>
        <button
          className="df-button icon-only"
          aria-label="Copy SHA-256 checksum"
          title="Copy checksum"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(doc.sha256);
              setCopied(true);
            } catch {
              setFailure("Unable to copy checksum.");
            }
          }}
        >
          {copied ? <Check size={16} /> : <Copy size={16} />}
        </button>
      </div>
      {!!doc.ocrPages?.length && (
        <section className="ocr-review-panel">
          <h4>Scanned source · OCR</h4>
          <p>
            Engine confidence is not clinical accuracy. Compare every OCR page
            with its original before confirmation.
          </p>
          {doc.ocrPages.map((p) => (
            <details key={p.page}>
              <summary>
                Page {p.page} · mean word confidence{" "}
                {p.meanWordConfidence ?? "N/A"}% · {p.lowConfidenceLineCount}{" "}
                low-confidence lines
              </summary>
              {p.lowConfidenceLines.map((l, i) => (
                <div key={i} className="ocr-low-line">
                  <mark>{l.text}</mark>{" "}
                  <small>{l.minimumWordConfidence}%</small>
                </div>
              ))}
              {!p.lowConfidenceLines.length && (
                <p>No low-confidence lines flagged; errors may still exist.</p>
              )}
            </details>
          ))}
          {doc.ocrReview ? (
            <p>
              Source compared by {doc.ocrReview.reviewer} ·{" "}
              {doc.ocrReview.reviewedAt}
            </p>
          ) : doc.processingState === "indexed" &&
            !["completed", "archived"].includes(selectedCase.status) ? (
            <>
              <label className="ocr-check">
                <input
                  type="checkbox"
                  checked={ocrChecked}
                  onChange={(e) => setOcrChecked(e.target.checked)}
                />{" "}
                I compared all OCR text against the original scan.
              </label>
              <textarea
                aria-label="OCR review notes"
                placeholder="Record source verification notes"
                value={ocrNotes}
                onChange={(e) => setOcrNotes(e.target.value)}
                maxLength={1000}
              />
              <button
                className="df-button primary"
                disabled={ocrBusy || !ocrChecked || !ocrNotes.trim()}
                onClick={async () => {
                  setOcrBusy(true);
                  setFailure("");
                  try {
                    await api("/documents/" + doc.id + "/ocr-review", "POST", {
                      confirmed: true,
                      notes: ocrNotes,
                    });
                    await refresh();
                  } catch (e) {
                    setFailure(String(e));
                  } finally {
                    setOcrBusy(false);
                  }
                }}
              >
                Confirm OCR source comparison
              </button>
            </>
          ) : (
            <p>Historical or read-only source.</p>
          )}
        </section>
      )}
      {span && (
        <div className="evidence-location">
          <span>Source citation · page {span.page}</span>
          <small>{span.section}</small>
        </div>
      )}
      {failure && (
        <div className="viewer-error" role="alert">
          <AlertCircle size={17} />
          <span>{failure}</span>
          {view === "original" && (
            <button
              className="text-action"
              onClick={() => setRetry((n) => n + 1)}
            >
              Retry
            </button>
          )}
        </div>
      )}
      {view === "text" ? (
        <>
          <div className="viewer-subtoolbar">
            <span>Extracted source text</span>
            <div>
              <button
                className="df-button icon-only"
                aria-label="Decrease text zoom"
                disabled={zoom <= 75}
                onClick={() => setZoom((n) => Math.max(75, n - 10))}
              >
                <Minus size={15} />
              </button>
              <span>{zoom}%</span>
              <button
                className="df-button icon-only"
                aria-label="Increase text zoom"
                disabled={zoom >= 155}
                onClick={() => setZoom((n) => Math.min(155, n + 10))}
              >
                <Plus size={15} />
              </button>
              <button
                className="df-button icon-only"
                aria-label="Reset text zoom"
                onClick={() => setZoom(100)}
              >
                <Maximize2 size={15} />
              </button>
            </div>
          </div>
          <div className="document-stage">
            <div
              className="document-paper"
              style={{ fontSize: `${(14 * zoom) / 100}px` }}
            >
              {span && !parts && (
                <p className="viewer-warning" role="status">
                  Exact source offset could not be verified. Check the original
                  file; no highlight was guessed.
                </p>
              )}
              {parts ? (
                <>
                  {parts.before}
                  <mark ref={mark}>{parts.quote}</mark>
                  {parts.after}
                </>
              ) : (
                doc.content || "Text extraction is not available yet."
              )}
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="viewer-subtoolbar">
            <span>Original file</span>
            <div>
              {displayOriginal?.pdf && (
                <>
                  <button
                    className="df-button icon-only"
                    aria-label="Previous PDF page"
                    disabled={currentPage <= 1}
                    onClick={() => setPage((n) => Math.max(1, n - 1))}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <span>
                    {currentPage} / {pages}
                  </span>
                  <button
                    className="df-button icon-only"
                    aria-label="Next PDF page"
                    disabled={currentPage >= pages}
                    onClick={() => setPage((n) => Math.min(pages, n + 1))}
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
            </div>
          </div>
          <div className="document-stage original-stage">
            {loading ? (
              <div role="status" className="viewer-empty">
                Loading the authorized original…
              </div>
            ) : displayOriginal ? (
              <>
                {displayOriginal.image ? (
                  <img
                    className="ocr-original-image"
                    alt={`Original ${doc.title}`}
                    src={displayOriginal.url}
                  />
                ) : (
                  <iframe
                    key={`${displayOriginal.url}-${currentPage}`}
                    sandbox=""
                    title={`Original ${doc.title}`}
                    src={
                      displayOriginal.url +
                      (displayOriginal.pdf ? `#page=${currentPage}` : "")
                    }
                  />
                )}
                <p>
                  Uses your browser's local file viewer. If preview is blocked,{" "}
                  <button
                    className="text-action"
                    onClick={() => void download()}
                  >
                    download the original
                  </button>
                  .
                </p>
              </>
            ) : (
              <p>Original file is not available.</p>
            )}
          </div>
        </>
      )}
      <footer className="viewer-footer">
        <span>Case {selectedCase.caseCode} · Synthetic record</span>
        <span title={doc.sha256}>SHA-256 {doc.sha256.slice(0, 12)}…</span>
      </footer>
    </section>
  );
}
