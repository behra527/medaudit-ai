import { useInbox } from "../lib/useInbox";
import { requestId as newRequestId } from "../lib/requestId";

import {
  canNavigate,
  routeFromHash,
  routeHash,
  type NavTab,
} from "../lib/navigation";
import React, { createContext, useContext, useState, ReactNode } from "react";
import {
  User,
  PatientCase,
  ClinicalDocument,
  Finding,
  ReviewEvent,
  ProcessingJob,
  ReviewStatus,
  SourceSpan,
  GroundedAnswer,
} from "../types";
import { api } from "../lib/api";
import { postDocument, type UploadReceipt } from "../lib/uploadTransport";
import { useEffect, useCallback, useRef } from "react";
interface ToastMessage {
  id: string;
  type: "success" | "info" | "warning" | "error";
  title: string;
  message: string;
}

interface AppContextType {
  inbox: ReturnType<typeof useInbox>;
  uploadLimitMB: number;
  createCase: (code: string, label: string) => Promise<void>;
  archiveCase: (id: string) => Promise<void>;
  allDocuments: ClinicalDocument[];
  editCase: (id: string, code: string, label: string) => Promise<void>;
  allCaseFindings: Finding[];
  currentUser: User;
  cases: PatientCase[];
  selectedCaseId: string;
  selectedCase: PatientCase;
  setSelectedCaseId: (id: string) => void;
  documents: ClinicalDocument[];
  findings: Finding[];
  selectedFindingId: string | null;
  setSelectedFindingId: (id: string | null) => void;
  activeSpanHighlight: SourceSpan | null;
  setActiveSpanHighlight: (span: SourceSpan | null) => void;
  activeDocType: string;
  setActiveDocType: (docType: string) => void;
  reviewEvents: ReviewEvent[];
  updateFindingReview: (
    findingId: string,
    status: ReviewStatus,
    notes: string,
  ) => Promise<void>;
  jobs: ProcessingJob[];
  retryJob: (jobId: string) => void;
  uploadDocument: (
    file: File,
    type: "admission_note" | "medication_list" | "discharge_summary",
    replaces?: string,
    onProgress?: (percent: number | null) => void,
  ) => Promise<UploadReceipt>;
  groundedQAHistory: GroundedAnswer[];
  groundedQAHistoryState: "loading" | "ready" | "error";
  reloadGroundedQAHistory: () => void;
  askGroundedQuestion: (
    query: string,
    requestId?: string,
  ) => Promise<GroundedAnswer>;
  toasts: ToastMessage[];
  addToast: (toast: Omit<ToastMessage, "id">) => void;
  removeToast: (id: string) => void;
  currentNavTab: NavTab;
  setCurrentNavTab: (tab: NavTab) => void;
  refresh: () => Promise<void>;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

type ServerState = {
  uploadLimitMB: number;
  cases: PatientCase[];
  documents: Record<string, ClinicalDocument[]>;
  findings: Record<string, Finding[]>;
  jobs: ProcessingJob[];
  reviewEvents: ReviewEvent[];
};
const emptyCase: PatientCase = {
  id: "",
  caseCode: "No case selected",
  patientPseudonym: "",
  age: 0,
  gender: "",
  primaryDiagnosis: "",
  admissionDate: "",
  dischargeDate: "",
  status: "new",
  ownerName: "",
  discrepancyCount: 0,
  resolvedCount: 0,
  documentsCount: 0,
};
export const AppProvider: React.FC<{
  children: ReactNode;
  currentUser: User;
}> = ({ children, currentUser }) => {
  const inbox = useInbox();
  const [data, setData] = useState<ServerState>({
    uploadLimitMB: 15,
    cases: [],
    documents: {},
    findings: {},
    jobs: [],
    reviewEvents: [],
  });
  const [loaded, setLoaded] = useState(false);
  const [failure, setFailure] = useState("");
  const [selectedCaseId, setId] = useState(() => {
    try {
      return sessionStorage.getItem("medaudit-case:" + currentUser.id) || "";
    } catch {
      return "";
    }
  });
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(
    null,
  );
  const [activeSpanHighlight, setActiveSpanHighlight] =
    useState<SourceSpan | null>(null);
  const [activeDocType, setActiveDocType] = useState("admission_note");
  const [currentNavTab, setNav] = useState<NavTab>(() =>
    routeFromHash(currentUser.role, window.location.hash),
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [qa, setQa] = useState<Record<string, GroundedAnswer[]>>({});
  const seq = useRef(0);
  const pendingRefresh = useRef(0);
  const qaRevision = useRef<Record<string, number>>({});
  const [qaState, setQaState] = useState<
    Record<string, "loading" | "ready" | "error">
  >({});
  const [qaReload, setQaReload] = useState(0);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    pendingRefresh.current = n;
    try {
      const x = await api<ServerState>("/state");
      if (n !== seq.current) return;
      setData(x);
      setId((id) =>
        x.cases.some((c) => c.id === id) ? id : x.cases[0]?.id || "",
      );
      setQa((old) =>
        Object.fromEntries(
          Object.entries(old).filter(([id]) =>
            x.cases.some((c) => c.id === id),
          ),
        ),
      );
      setFailure("");
      setLoaded(true);
    } catch (e) {
      if (n === seq.current) setFailure(String(e));
    } finally {
      if (pendingRefresh.current === n) pendingRefresh.current = 0;
    }
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => {
      if (!pendingRefresh.current) void refresh();
    }, 3000);
    return () => {
      clearInterval(timer);
      seq.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (!selectedCaseId) return;
    let alive = true;
    const id = selectedCaseId;
    const revision = qaRevision.current[id] || 0;
    setQaState((q) => ({ ...q, [id]: "loading" }));
    api<GroundedAnswer[]>("/cases/" + id + "/answers")
      .then((a) => {
        if (alive) {
          if ((qaRevision.current[id] || 0) === revision)
            setQa((q) => ({ ...q, [id]: a }));
          setQaState((q) => ({ ...q, [id]: "ready" }));
        }
      })
      .catch(() => {
        if (alive) setQaState((q) => ({ ...q, [id]: "error" }));
      });
    return () => {
      alive = false;
    };
  }, [selectedCaseId, qaReload]);
  useEffect(() => {
    if (!loaded) return;
    try {
      if (selectedCaseId)
        sessionStorage.setItem(
          "medaudit-case:" + currentUser.id,
          selectedCaseId,
        );
      else sessionStorage.removeItem("medaudit-case:" + currentUser.id);
    } catch {}
  }, [loaded, selectedCaseId, currentUser.id]);
  const documents = data.documents[selectedCaseId] || [];
  const findings = data.findings[selectedCaseId] || [];
  const selectedCase =
    data.cases.find((c) => c.id === selectedCaseId) || emptyCase;
  useEffect(() => {
    const sync = () => {
      const tab = routeFromHash(currentUser.role, window.location.hash);
      setNav(tab);
      if (window.location.hash !== routeHash(tab))
        window.history.replaceState(null, "", routeHash(tab));
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [currentUser.role]);
  const removeToast = (id: string) =>
    setToasts((t) => t.filter((x) => x.id !== id));
  const addToast = (t: Omit<ToastMessage, "id">) => {
    const id = newRequestId();
    setToasts((x) => [...x, { ...t, id }]);
    setTimeout(() => removeToast(id), 5000);
  };
  const setSelectedCaseId = (id: string) => {
    setId(id);
    setSelectedFindingId(null);
    setActiveSpanHighlight(null);
    setActiveDocType("admission_note");
  };
  const setCurrentNavTab = (tab: NavTab) => {
    if (canNavigate(currentUser.role, tab)) {
      setNav(tab);
      if (window.location.hash !== routeHash(tab))
        window.location.hash = routeHash(tab);
    }
  };
  const createCase = async (code: string, label: string) => {
    const c = await api<PatientCase>("/cases", "POST", { code, label });
    await refresh();
    setSelectedCaseId(c.id);
    setCurrentNavTab("review");
  };
  const editCase = async (id: string, code: string, label: string) => {
    await api("/cases/" + id, "PATCH", { code, label });
    await refresh();
  };
  const archiveCase = async (id: string) => {
    await api("/cases/" + id + "/archive", "POST");
    await refresh();
  };
  const updateFindingReview = async (
    id: string,
    status: ReviewStatus,
    notes: string,
  ) => {
    await api("/findings/" + id + "/review", "PATCH", { status, notes });
    await refresh();
    addToast({
      type: "success",
      title: "Review saved",
      message: "Decision recorded on the server.",
    });
  };
  const retryJob = (id: string) => {
    void api("/jobs/" + id + "/retry", "POST")
      .then(refresh)
      .catch((e) =>
        addToast({ type: "error", title: "Retry failed", message: String(e) }),
      );
  };
  const uploadDocument = async (
    file: File,
    type: "admission_note" | "medication_list" | "discharge_summary",
    replaces?: string,
    onProgress?: (percent: number | null) => void,
  ) => {
    const form = new FormData();
    form.append("file", file);
    form.append("type", type);
    if (replaces) form.append("replaces", replaces);
    const receipt = await postDocument(
      "/cases/" + selectedCaseId + "/documents",
      form,
      onProgress,
    );
    await refresh();
    addToast({
      type: "success",
      title: "Document uploaded",
      message: "Server processing job queued.",
    });
    return receipt;
  };
  const askGroundedQuestion = async (query: string, requestId?: string) => {
    const a = await api<GroundedAnswer>(
      "/cases/" + selectedCaseId + "/ask",
      "POST",
      { query, requestId },
    );
    qaRevision.current[selectedCaseId] =
      (qaRevision.current[selectedCaseId] || 0) + 1;
    setQa((q) => ({
      ...q,
      [selectedCaseId]: [a, ...(q[selectedCaseId] || [])],
    }));
    return a;
  };
  if (!loaded)
    return (
      <main className="app-loading">
        <h1>Connecting to MedAudit AI</h1>
        <p>{failure || "Loading your workspace…"}</p>
        <button className="df-button" onClick={() => void refresh()}>
          Retry
        </button>
      </main>
    );
  return (
    <AppContext.Provider
      value={{
        inbox,
        uploadLimitMB: data.uploadLimitMB,
        refresh,
        createCase,
        archiveCase,
        editCase,
        allDocuments: Object.values(data.documents).flat(),
        allCaseFindings: Object.values(data.findings).flat(),
        currentUser,
        cases: data.cases,
        selectedCaseId,
        selectedCase,
        setSelectedCaseId,
        documents,
        findings,
        selectedFindingId,
        setSelectedFindingId,
        activeSpanHighlight,
        setActiveSpanHighlight,
        activeDocType,
        setActiveDocType,
        reviewEvents: data.reviewEvents,
        updateFindingReview,
        jobs: data.jobs,
        retryJob,
        uploadDocument,
        groundedQAHistory: qa[selectedCaseId] || [],
        groundedQAHistoryState: qaState[selectedCaseId] || "loading",
        reloadGroundedQAHistory: () => setQaReload((v) => v + 1),
        askGroundedQuestion,
        toasts,
        addToast,
        removeToast,
        currentNavTab,
        setCurrentNavTab,
      }}
    >
      {failure && (
        <div role="alert" className="stale-banner">
          Server connection lost; displayed records may be stale. {failure}
        </div>
      )}
      {children}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error("useApp must be used within an AppProvider");
  }
  return context;
};
