import React from "react";
import {
  DiscrepancySeverity,
  ReviewStatus,
  ProcessingState,
} from "../../types";
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Clock,
  Info,
  ShieldCheck,
} from "lucide-react";

export const SeverityBadge: React.FC<{
  severity: DiscrepancySeverity;
  className?: string;
}> = ({ severity, className = "" }) => {
  switch (severity) {
    case "high":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-red-50 text-red-700 border border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800/80 ${className}`}
        >
          <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
          Potential conflict
        </span>
      );
    case "medium":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80 ${className}`}
        >
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
          Clarification Needed
        </span>
      );
    case "low":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800/80 ${className}`}
        >
          <Info className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
          Informational
        </span>
      );
    default:
      return (
        <span
          className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-700 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700 ${className}`}
        >
          {severity}
        </span>
      );
  }
};

export const ReviewStatusBadge: React.FC<{
  status: ReviewStatus;
  className?: string;
}> = ({ status, className = "" }) => {
  switch (status) {
    case "expected_change":
      return (
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-medium bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/80 ${className}`}
        >
          <CheckCircle className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
          Expected Change
        </span>
      );
    case "requires_clarification":
      return (
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-medium bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/80 ${className}`}
        >
          <AlertTriangle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
          Requires clarification
        </span>
      );
    case "not_applicable":
      return (
        <span
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 ${className}`}
        >
          Not Applicable
        </span>
      );
    case "unreviewed":
    default:
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-semibold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/80 ${className}`}
        >
          <span className="w-1.5 h-1.5 rounded-full bg-rose-600 dark:bg-rose-400" />
          Pending Review
        </span>
      );
  }
};

export const ProcessingBadge: React.FC<{
  state: ProcessingState;
  className?: string;
}> = ({ state, className = "" }) => {
  switch (state) {
    case "indexed":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-medium bg-teal-50 text-teal-700 border border-teal-200 dark:bg-teal-950 dark:text-teal-300 dark:border-teal-800 ${className}`}
        >
          <ShieldCheck className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
          Processed
        </span>
      );
    case "extracting":
    case "comparing":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-medium bg-blue-50 text-blue-700 border border-blue-200 dark:bg-blue-950 dark:text-blue-300 dark:border-blue-800 ${className}`}
        >
          <Clock className="w-3 h-3 animate-spin text-blue-600" />
          Processing ({state})
        </span>
      );
    case "failed":
      return (
        <span
          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-medium bg-red-50 text-red-700 border border-red-200 dark:bg-red-950 dark:text-red-300 dark:border-red-800 ${className}`}
        >
          Failed
        </span>
      );
    default:
      return (
        <span
          className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-medium bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300 ${className}`}
        >
          {state}
        </span>
      );
  }
};
