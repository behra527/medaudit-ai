import { requestId as newRequestId } from "../lib/requestId";
import React, { useState, useRef, useEffect } from "react";
import { useApp } from "../context/AppContext";
import { GroundedQAPanel } from "../components/clinical/GroundedQAPanel";
import { Search, FileText, ArrowUpRight } from "lucide-react";
import type { SearchResult } from "../types";
import { api } from "../lib/api";
export const SemanticSearchRAGView: React.FC = () => {
  const {
    selectedCase,
    documents,
    setActiveDocType,
    setActiveSpanHighlight,
    setCurrentNavTab,
  } = useApp();
  const [query, setQuery] = useState("");
  const [submitted, setSubmitted] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [mode, setMode] = useState("Local search");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [stopping, setStopping] = useState(false);
  const active = useRef<string | null>(null);
  const caseId = selectedCase.id;
  useEffect(
    () => () => {
      if (active.current && caseId)
        void api(
          "/cases/" + caseId + "/ai/" + active.current + "/cancel",
          "POST",
        ).catch(() => {});
    },
    [caseId],
  );
  const stop = async () => {
    if (!active.current || stopping) return;
    setStopping(true);
    try {
      await api(
        "/cases/" + caseId + "/ai/" + active.current + "/cancel",
        "POST",
      );
    } catch (e) {
      setError(String(e));
      setStopping(false);
    }
  };
  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (active.current || !query.trim() || !caseId) return;
    const requestId = newRequestId();
    active.current = requestId;
    setError("");
    setResults([]);
    setBusy(true);
    try {
      const r = await api<{ results: SearchResult[]; mode: string }>(
        "/cases/" + caseId + "/search",
        "POST",
        { query, requestId },
      );
      setSubmitted(query.trim());
      setResults(r.results);
      setMode(r.mode);
    } catch (e) {
      setError(String(e));
      setResults([]);
      setMode("Search unavailable");
    } finally {
      active.current = null;
      setStopping(false);
      setBusy(false);
    }
  };
  return (
    <div className="content-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Case {selectedCase.caseCode}</div>
          <h1>Semantic Search</h1>
          <p>Find relevant passages in the selected synthetic case.</p>
        </div>
        <span className="demo-pill">{mode}</span>
      </div>
      <div className="notice-panel">
        <FileText size={19} />
        <p>
          Search is restricted to the selected case. The server reports the
          actual retrieval mode.
        </p>
      </div>
      <div className="search-layout">
        <section className="surface-panel search-panel">
          <div className="panel-heading">
            <div>
              <h2>Search case documents</h2>
              <p>{documents.length} documents available</p>
            </div>
          </div>
          <form className="search-form" onSubmit={search}>
            <label className="search-control">
              <Search size={18} />
              <input
                aria-label="Search clinical evidence"
                value={query}
                maxLength={1000}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Medication, allergy or follow-up"
              />
            </label>
            <button
              className="df-button primary"
              type="submit"
              disabled={busy || !query.trim() || !caseId}
            >
              {busy ? "Searching…" : "Search"}
            </button>
            {busy && (
              <button
                type="button"
                className="df-button"
                disabled={stopping}
                onClick={() => void stop()}
              >
                {stopping ? "Stopping…" : "Stop"}
              </button>
            )}
          </form>
          <div className="result-list">
            {error && (
              <div role="alert" className="auth-error">
                {error}
              </div>
            )}
            <h3>
              {submitted
                ? `${results.length} matching passages`
                : "Evidence results"}
            </h3>
            {results.map((r) => (
              <article className="evidence-panel" key={r.documentId + r.spanId}>
                <div className="evidence-heading">
                  <span>{r.documentTitle}</span>
                  <button
                    className="text-action"
                    onClick={() => {
                      const d = documents.find((d) => d.id === r.documentId);
                      const s = d?.spans.find((s) => s.id === r.spanId);
                      if (d && s) {
                        setActiveDocType(d.id);
                        setActiveSpanHighlight(s);
                        setCurrentNavTab("evidence");
                      }
                    }}
                  >
                    Page {r.page}
                    <ArrowUpRight size={15} />
                  </button>
                </div>
                <blockquote>{r.text}</blockquote>
                <small>{r.section}</small>
              </article>
            ))}
            {!error && !results.length && (
              <div className="empty-panel">
                <Search size={24} />
                <p>
                  {submitted
                    ? "No passages match this query. Try another term."
                    : "Enter a search term to find source passages."}
                </p>
              </div>
            )}
          </div>
        </section>
        <div className="qa-pane">
          <GroundedQAPanel />
        </div>
      </div>
    </div>
  );
};
