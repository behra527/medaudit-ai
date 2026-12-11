import { requestId as newRequestId } from "../../lib/requestId";
import { useState, useEffect, useLayoutEffect, useRef, useMemo } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Copy,
  Cpu,
  FileText,
  ShieldCheck,
  Sparkles,
  Square,
  AlertTriangle,
  ArrowUpRight,
} from "lucide-react";
import { api } from "../../lib/api";
import { LocalAIStatus } from "./LocalAIStatus";
import { useApp } from "../../context/AppContext";
import {
  chronologicalAnswers,
  nearChatBottom,
} from "../../lib/chatPresentation";
import type { GroundedAnswer } from "../../types";

const sampleQuestions = [
  "What medications are recorded in this case?",
  "What allergies are documented?",
  "What follow-up details are documented?",
];

export function GroundedQAPanel() {
  const {
    selectedCase,
    askGroundedQuestion,
    groundedQAHistory,
    groundedQAHistoryState,
    reloadGroundedQAHistory,
    documents,
    setActiveDocType,
    setActiveSpanHighlight,
    setCurrentNavTab,
    addToast,
  } = useApp();
  const caseId = selectedCase.id;
  const [inputQuery, setInputQuery] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [failed, setFailed] = useState<{
    query: string;
    message: string;
    cancelled: boolean;
  } | null>(null);
  const [stopping, setStopping] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const [copied, setCopied] = useState<number | null>(null);
  const active = useRef<string | null>(null),
    feed = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    pinned = useRef(true),
    mounted = useRef(true);
  const history = useMemo(
    () => chronologicalAnswers(groundedQAHistory),
    [groundedQAHistory],
  );
  const isLoading = pending !== null;
  const canAsk = !!caseId && groundedQAHistoryState !== "loading";
  const scrollLatest = () => {
    const el = feed.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
      pinned.current = true;
      setAtBottom(true);
    }
  };
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (active.current && caseId)
        void api(
          "/cases/" + caseId + "/ai/" + active.current + "/cancel",
          "POST",
        ).catch(() => {});
    };
  }, [caseId]);
  useLayoutEffect(() => {
    if (pinned.current) scrollLatest();
  }, [history.length, pending, failed, caseId]);
  useLayoutEffect(() => {
    const el = input.current;
    if (el) {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, 144) + "px";
    }
  }, [inputQuery]);
  // A resize (e.g. a long answer, mobile keyboard, model details) should only follow
  // the newest turn when the reader has not intentionally scrolled back.
  useEffect(() => {
    const el = feed.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (pinned.current) scrollLatest();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const handleScroll = () => {
    const el = feed.current;
    if (el) {
      const near = nearChatBottom(
        el.scrollHeight,
        el.scrollTop,
        el.clientHeight,
      );
      pinned.current = near;
      setAtBottom(near);
    }
  };
  const handleAsk = async (queryText: string) => {
    const query = queryText.trim();
    if (!query || query.length > 1000 || active.current || !canAsk) return;
    const requestId = newRequestId();
    active.current = requestId;
    pinned.current = true;
    setAtBottom(true);
    setFailed(null);
    setPending(query);
    setInputQuery("");
    try {
      await askGroundedQuestion(query, requestId);
    } catch (e) {
      if (mounted.current) {
        const cancelled = String(e).includes("request cancelled");
        setFailed({
          query,
          message: cancelled
            ? "Request stopped. You can ask again."
            : String(e),
          cancelled,
        });
      }
    } finally {
      active.current = null;
      if (mounted.current) {
        setPending(null);
        setStopping(false);
      }
    }
  };
  const stop = async () => {
    if (!active.current || stopping) return;
    setStopping(true);
    try {
      await api(
        "/cases/" + caseId + "/ai/" + active.current + "/cancel",
        "POST",
      );
    } catch (e) {
      if (mounted.current) {
        setStopping(false);
        addToast({
          type: "info",
          title: "Stop request not accepted",
          message: String(e),
        });
      }
    }
  };
  const copy = async (item: GroundedAnswer, index: number) => {
    try {
      const sources = item.citations
        .map(
          (c) =>
            `[${c.citationNumber}] ${c.documentTitle} (p.${c.page}): ${c.quote}`,
        )
        .join("\n");
      await navigator.clipboard.writeText(
        item.answer + (sources ? "\n\nSources:\n" + sources : ""),
      );
      setCopied(index);
      addToast({
        type: "success",
        title: "Evidence copied",
        message: "Answer and source references copied.",
      });
    } catch {
      addToast({
        type: "info",
        title: "Clipboard unavailable",
        message: "Select the answer text to copy it manually.",
      });
    }
  };
  const sourceFor = (cite: GroundedAnswer["citations"][number]) => {
    const doc = documents.find(
      (d) =>
        (cite.documentId
          ? d.id === cite.documentId
          : d.title === cite.documentTitle) &&
        d.spans.some((s) =>
          cite.spanId
            ? s.id === cite.spanId
            : s.page === cite.page && s.sourceText === cite.quote,
        ),
    );
    const span = doc?.spans.find((s) =>
      cite.spanId
        ? s.id === cite.spanId
        : s.page === cite.page && s.sourceText === cite.quote,
    );
    return { doc, span };
  };
  const question = (text: string) => (
    <div className="chat-question">
      <span className="chat-question-label">You</span>
      <div className="chat-bubble">{text}</div>
    </div>
  );
  return (
    <section className="clinical-chat" aria-label="Case evidence conversation">
      <header className="chat-header">
        <div className="chat-identity">
          <span className="chat-avatar">
            <Sparkles size={19} />
          </span>
          <div>
            <h2>Evidence Q&A</h2>
            <p>{selectedCase.caseCode} · Case-scoped assistant</p>
          </div>
        </div>
        <span className="chat-local">
          <Cpu size={14} /> Local Ollama
        </span>
      </header>
      <div className="chat-safety">
        <ShieldCheck size={16} />
        <span>
          Synthetic evidence only. Not a clinical conclusion. Prescribing is
          blocked.
        </span>
      </div>
      <details className="chat-model">
        <summary>
          <span>
            <Cpu size={14} /> Model & retrieval status
          </span>
          <ChevronDown size={15} />
        </summary>
        <LocalAIStatus caseId={caseId} />
      </details>
      <div className="chat-feed-wrap">
        <div
          ref={feed}
          className="chat-feed"
          role="log"
          aria-label="Conversation history"
          aria-live="polite"
          tabIndex={0}
          onScroll={handleScroll}
        >
          <div className="chat-transcript">
            {groundedQAHistoryState === "loading" && (
              <p className="chat-history-state" role="status">
                Loading saved case conversation…
              </p>
            )}
            {groundedQAHistoryState === "error" && (
              <div className="chat-failure" role="alert">
                <AlertTriangle size={16} />
                <div>
                  Saved conversation could not be loaded.{" "}
                  <button
                    type="button"
                    className="text-action"
                    disabled={isLoading}
                    onClick={reloadGroundedQAHistory}
                  >
                    Retry history
                  </button>
                </div>
              </div>
            )}
            {!history.length &&
              !pending &&
              !failed &&
              groundedQAHistoryState !== "loading" && (
                <div className="chat-empty">
                  <span className="chat-empty-icon">
                    <Sparkles size={30} />
                  </span>
                  <h3>What would you like to verify?</h3>
                  <p>
                    Ask about documented medications, allergies or follow-up
                    plans. Answers include source evidence from this case;
                    unsupported questions abstain.
                  </p>
                  <div className="chat-prompts">
                    {sampleQuestions.map((q) => (
                      <button
                        type="button"
                        key={q}
                        disabled={!canAsk}
                        onClick={() => void handleAsk(q)}
                      >
                        <FileText size={16} />
                        <span>{q}</span>
                        <ArrowUpRight size={15} />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            {history.map((item, index) => (
              <article className="chat-turn" key={index}>
                {question(item.query)}
                <div className="chat-response">
                  <span className="chat-avatar small">
                    <Sparkles size={16} />
                  </span>
                  <div className="chat-response-body">
                    <div className="chat-answer-heading">
                      <strong>MedAudit AI</strong>
                      <span>Documented evidence</span>
                    </div>
                    {item.isAbstention && (
                      <div className="chat-abstain">
                        <AlertTriangle size={16} /> Insufficient evidence
                      </div>
                    )}
                    <p className="chat-answer">{item.answer}</p>
                    {!!item.citations?.length && (
                      <details className="chat-sources">
                        <summary>
                          <FileText size={16} />
                          <strong>
                            Grounding Evidence ({item.citations.length})
                          </strong>
                          <ChevronDown size={16} />
                        </summary>
                        <div className="chat-source-list">
                          {item.citations.map((cite, i) => {
                            const { doc, span } = sourceFor(cite);
                            const inactive = documents.some(
                              (d) =>
                                d.id === cite.documentId &&
                                d.processingState !== "indexed",
                            );
                            return (
                              <article key={i} className="chat-source">
                                <div className="chat-source-title">
                                  <span className="chat-cite">
                                    {cite.citationNumber}
                                  </span>
                                  <div>
                                    <strong>{cite.documentTitle}</strong>
                                    <small>
                                      Page {cite.page} · {cite.section}
                                      {inactive && (
                                        <span className="chat-inactive">
                                          {" "}
                                          · Historical / inactive
                                        </span>
                                      )}
                                      {doc?.ocrPages?.some(
                                        (p) => p.page === cite.page,
                                      ) && (
                                        <span className="chat-inactive">
                                          {" "}
                                          · OCR{" "}
                                          {doc.ocrReview
                                            ? "source compared"
                                            : "not yet compared"}
                                        </span>
                                      )}
                                    </small>
                                  </div>
                                </div>
                                <blockquote>{cite.quote}</blockquote>
                                {doc && span && (
                                  <button
                                    type="button"
                                    className="text-action"
                                    onClick={() => {
                                      setActiveDocType(doc.id);
                                      setActiveSpanHighlight(span);
                                      setCurrentNavTab("evidence");
                                    }}
                                  >
                                    Open source evidence{" "}
                                    <ArrowUpRight size={13} />
                                  </button>
                                )}
                              </article>
                            );
                          })}
                        </div>
                      </details>
                    )}
                    <div className="chat-meta">
                      <span>
                        {item.modelName} · {item.inferenceTimeMs} ms{" "}
                        {item.retrievalMode && `· ${item.retrievalMode}`}
                      </span>
                      <button
                        type="button"
                        className="chat-copy"
                        onClick={() => void copy(item, index)}
                        aria-label="Copy answer and sources"
                        title="Copy answer and sources"
                      >
                        {copied === index ? (
                          <Check size={15} />
                        ) : (
                          <Copy size={15} />
                        )}
                        <span>{copied === index ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            ))}
            {pending && (
              <article className="chat-turn">
                {question(pending)}
                <div className="chat-response">
                  <span className="chat-avatar small">
                    <Sparkles size={16} />
                  </span>
                  <div className="chat-response-body">
                    <div className="chat-answer-heading">
                      <strong>MedAudit AI</strong>
                    </div>
                    <div className="chat-wait" role="status">
                      <span className="chat-loading-dot" />
                      {stopping
                        ? "Stopping local request…"
                        : "Retrieving local case evidence…"}
                    </div>
                  </div>
                </div>
              </article>
            )}
            {failed && (
              <article className="chat-turn">
                {question(failed.query)}
                <div
                  className="chat-failure"
                  role={failed.cancelled ? "status" : "alert"}
                >
                  <AlertTriangle size={17} />
                  <div>
                    <strong>
                      {failed.cancelled
                        ? "Question stopped"
                        : "Question failed"}
                    </strong>
                    <p>{failed.message}</p>
                    <button
                      type="button"
                      className="text-action"
                      onClick={() => void handleAsk(failed.query)}
                    >
                      Try again
                    </button>
                  </div>
                </div>
              </article>
            )}
          </div>
        </div>
        {!atBottom && (
          <button type="button" className="chat-jump" onClick={scrollLatest}>
            <ArrowDown size={16} /> Latest message
          </button>
        )}
      </div>
      <footer className="chat-footer">
        <form
          className="chat-composer"
          onSubmit={(e) => {
            e.preventDefault();
            void handleAsk(inputQuery);
          }}
        >
          <textarea
            ref={input}
            aria-label="Ask a question about this case"
            rows={1}
            value={inputQuery}
            maxLength={1000}
            onChange={(e) => setInputQuery(e.target.value)}
            onKeyDown={(e) => {
              if (
                e.key === "Enter" &&
                !e.shiftKey &&
                !e.nativeEvent.isComposing
              ) {
                e.preventDefault();
                void handleAsk(inputQuery);
              }
            }}
            placeholder="Ask about this case…"
          />
          <div className="chat-composer-actions">
            <span>
              {inputQuery.length > 850
                ? `${inputQuery.length}/1000`
                : "Enter to send · Shift+Enter for a new line"}
            </span>
            {isLoading ? (
              <button
                type="button"
                className="chat-send"
                disabled={stopping}
                onClick={() => void stop()}
                aria-label="Stop query"
                title="Stop query"
              >
                <Square size={17} fill="currentColor" />
              </button>
            ) : (
              <button
                type="submit"
                className="chat-send"
                disabled={!inputQuery.trim() || !canAsk}
                aria-label="Send query"
                title="Send query"
              >
                <ArrowUp size={22} />
              </button>
            )}
          </div>
        </form>
        <p>
          AI findings require human review. Historical answers may reference
          inactive documents.
        </p>
      </footer>
    </section>
  );
}
