export type UserRole = "clinical_reviewer" | "administrator";

export interface User {
  id: string;
  name: string;
  role: UserRole;
  email: string;
  department: string;
}

export type CaseStatus = "new" | "in_review" | "completed" | "archived";

export interface PatientCase {
  id: string;
  caseCode: string;
  patientPseudonym: string;
  age: number;
  gender: string;
  primaryDiagnosis: string;
  admissionDate: string;
  dischargeDate: string;
  status: CaseStatus;
  ownerName: string;
  discrepancyCount: number;
  resolvedCount: number;
  documentsCount: number;
  notes?: string;
}

export type DocumentType =
  "admission_note" | "medication_list" | "discharge_summary";
export type ProcessingState =
  "queued" | "extracting" | "comparing" | "indexed" | "failed" | "rejected";

export interface SourceSpan {
  id: string;
  documentId: string;
  documentType: DocumentType;
  documentTitle: string;
  page: number;
  section: string;
  startOffset: number;
  endOffset: number;
  sourceText: string;
}

export interface ClinicalFact {
  type: string;
  name: string;
  value: string;
  normalized: string;
  frequency?: string;
  strength?: string | null;
  context?: string;
  route?: string | null;
  extractionVersion?: string;
  allergyState?: string;
  followupState?: string;
  span: SourceSpan;
  status: string;
}

export interface ClinicalDocument {
  id: string;
  caseId: string;
  title: string;
  type: DocumentType;
  sha256: string;
  pageCount: number;
  processingState: ProcessingState;
  uploadedAt: string;
  version?: number;
  replacesDocumentId?: string | null;
  supersededByDocumentId?: string | null;
  rejectionReason?: string;
  documentDate?: string | null;
  documentDateStatus?: string;
  extractionVersion?: string;
  extractionMethod?: "native_text" | "ocr";
  ocrPages?: {
    page: number;
    meanWordConfidence: number | null;
    wordCount: number;
    lowConfidenceLineCount: number;
    lowConfidenceLines: { text: string; minimumWordConfidence: number }[];
  }[];
  ocrReview?: {
    reviewer: string;
    reviewerId: string;
    reviewedAt: string;
    notes: string;
  } | null;
  completeMedicationList?: boolean;
  content: string;
  spans: SourceSpan[];
  facts?: ClinicalFact[];
}

export type DiscrepancyCategory =
  | "dose_mismatch"
  | "allergy_conflict"
  | "missing_followup"
  | "frequency_mismatch"
  | "omitted_medication";

export type DiscrepancySeverity = "high" | "medium" | "low" | "info";

export type ReviewStatus =
  | "unreviewed"
  | "expected_change"
  | "requires_clarification"
  | "not_applicable";

export interface Finding {
  id: string;
  caseId: string;
  ruleId: string;
  title: string;
  category: DiscrepancyCategory;
  severity: DiscrepancySeverity;
  description: string;
  clinicalImpact: string;
  admissionEvidence: SourceSpan;
  dischargeEvidence: SourceSpan;
  reviewStatus: ReviewStatus;
  reviewerNotes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  confidenceScore: number;
  evidenceBasis?: string;
}

export interface ReviewEvent {
  id: string;
  findingId: string;
  caseId: string;
  userName: string;
  action: "status_change" | "note_added" | "flagged";
  previousStatus: ReviewStatus;
  newStatus: ReviewStatus;
  comment: string;
  timestamp: string;
}

export interface ProcessingJob {
  id: string;
  documentId?: string;
  caseId: string;
  caseCode: string;
  taskName: string;
  status: "queued" | "running" | "completed" | "failed" | "cancelled";
  progress: number;
  createdAt?: string;
  startedAt: string | null;
  cancellationReason?: string;
  completedAt?: string;
  errorMessage?: string;
  workerId: string;
}

export interface SearchResult {
  spanId: string;
  documentId: string;
  documentTitle: string;
  page: number;
  section: string;
  text: string;
  score: number;
  category: string;
}

export interface GroundedAnswer {
  retrievalMode?: string;
  query: string;
  answer: string;
  isAbstention: boolean;
  abstentionReason?: string;
  citations: {
    citationNumber: number;
    documentId?: string;
    spanId?: string;
    documentTitle: string;
    page: number;
    section: string;
    quote: string;
  }[];
  modelName: string;
  inferenceTimeMs: number;
}
