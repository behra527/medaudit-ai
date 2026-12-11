import { useEffect, useState } from "react";
import { api } from "../../lib/api";
type Status = {
  model: string;
  embeddingModel: string;
  modelAvailable: boolean;
  embeddingAvailable: boolean;
  activeDocuments: number;
  llmVerified?: boolean;
  embeddingVerified?: boolean;
  mode: string;
};
export function LocalAIStatus({ caseId }: { caseId: string }) {
  const [data, setData] = useState<Status | null>(null);
  const [error, setError] = useState(false);
  const [revision, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setData(null);
    setError(false);
    if (caseId)
      api<Status>("/cases/" + caseId + "/ai/status")
        .then((v) => {
          if (live) setData(v);
        })
        .catch(() => {
          if (live) setError(true);
        });
    return () => {
      live = false;
    };
  }, [caseId, revision]);
  return (
    <div
      className="px-4 py-2 border-b border-slate-200 text-xs"
      aria-live="polite"
    >
      {!caseId ? (
        "Select a clinical case."
      ) : error ? (
        "Local AI status unavailable."
      ) : !data ? (
        "Checking configured local models…"
      ) : (
        <>
          <div>
            LLM: {data.model} —{" "}
            {data.modelAvailable
              ? data.llmVerified
                ? "Installed (last synthetic probe passed)"
                : "Installed (no passing current-tag probe)"
              : "Unavailable"}
          </div>
          <div>
            Embeddings: {data.embeddingModel} —{" "}
            {data.embeddingAvailable
              ? data.embeddingVerified
                ? "Installed (last synthetic probe passed)"
                : "Installed"
              : "Keyword fallback may be used"}
          </div>
          <div>{data.activeDocuments} processed documents · local only</div>
        </>
      )}{" "}
      {caseId && (
        <button className="text-action" onClick={() => refresh((x) => x + 1)}>
          Refresh model status
        </button>
      )}
    </div>
  );
}
