import React from "react";
import { Finding, SourceSpan } from "../../types";
import { SeverityBadge, ReviewStatusBadge } from "../ui/Badge";
import { useApp } from "../../context/AppContext";
import {
  FileText,
  ArrowRight,
  CheckCircle2,
  Eye,
  Sparkles,
  Stethoscope,
} from "lucide-react";

interface DiscrepancyCardProps {
  finding: Finding;
  onOpenReviewModal: (finding: Finding) => void;
}

export const DiscrepancyCard: React.FC<DiscrepancyCardProps> = ({
  finding,
  onOpenReviewModal,
}) => {
  const {
    selectedFindingId,
    setSelectedFindingId,
    setActiveSpanHighlight,
    setActiveDocType,
  } = useApp();

  const isSelected = selectedFindingId === finding.id;

  const handleSelectAdmission = (e: React.MouseEvent, span: SourceSpan) => {
    e.stopPropagation();
    setSelectedFindingId(finding.id);
    setActiveDocType(span.documentId);
    setActiveSpanHighlight(span);
  };

  const handleSelectDischarge = (e: React.MouseEvent, span: SourceSpan) => {
    e.stopPropagation();
    setSelectedFindingId(finding.id);
    setActiveDocType(span.documentId);
    setActiveSpanHighlight(span);
  };

  return (
    <div
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          setSelectedFindingId(finding.id);
          setActiveDocType(finding.dischargeEvidence.documentId);
          setActiveSpanHighlight(finding.dischargeEvidence);
        }
      }}
      onClick={() => {
        setSelectedFindingId(finding.id);
        setActiveDocType(finding.dischargeEvidence.documentId);
        setActiveSpanHighlight(finding.dischargeEvidence);
      }}
      className={`p-3.5 rounded-lg border transition-all cursor-pointer text-left ${
        isSelected
          ? "bg-teal-50/40 dark:bg-teal-950/30 border-teal-600 dark:border-teal-500 shadow-2xs ring-1 ring-teal-600/30"
          : "bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700"
      }`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-3 mb-2">
        <div>
          <div className="flex items-center gap-2 mb-1 flex-wrap">
            <SeverityBadge severity={finding.severity} />
            <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-1.5 py-0.2 rounded border border-slate-200 dark:border-slate-700">
              {finding.ruleId}
            </span>
            <span className="text-[10px] text-teal-700 dark:text-teal-400 font-mono">
              Rule-based finding · human review required
            </span>
          </div>
          <h4 className="font-semibold text-slate-900 dark:text-slate-100 text-xs leading-snug">
            {finding.title}
          </h4>
        </div>

        <ReviewStatusBadge status={finding.reviewStatus} />
      </div>

      {/* Description */}
      <p className="text-xs text-slate-600 dark:text-slate-300 mb-2.5 leading-relaxed">
        {finding.description}
      </p>

      {/* Clinical Impact Alert Box */}
      <div className="mb-2.5 p-2 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/50 flex items-start gap-2">
        <Stethoscope className="w-3.5 h-3.5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
        <div className="text-[11px] text-amber-900 dark:text-amber-200/90 leading-relaxed">
          <span className="font-semibold text-amber-800 dark:text-amber-300">
            Clinical Impact:{" "}
          </span>
          {finding.clinicalImpact}
        </div>
      </div>

      {/* Side-by-side Evidence Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-2 mb-2.5 text-xs">
        {/* Admission Evidence */}
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              handleSelectAdmission(e as any, finding.admissionEvidence);
            }
          }}
          onClick={(e) => handleSelectAdmission(e, finding.admissionEvidence)}
          className="p-2 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-teal-500 transition-colors group cursor-pointer text-left"
          title="Click to view & highlight in Admission Note"
        >
          <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-1">
            <span className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <FileText className="w-3 h-3 text-slate-400" />
              Admission (p.{finding.admissionEvidence.page})
            </span>
            <span className="text-teal-700 dark:text-teal-400 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 text-[9px] font-medium">
              <Eye className="w-2.5 h-2.5" /> View
            </span>
          </div>
          <blockquote className="text-[11px] text-slate-700 dark:text-slate-300 font-mono italic line-clamp-2">
            "{finding.admissionEvidence.sourceText}"
          </blockquote>
        </div>

        {/* Discharge Evidence */}
        <div
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              handleSelectDischarge(e as any, finding.dischargeEvidence);
            }
          }}
          onClick={(e) => handleSelectDischarge(e, finding.dischargeEvidence)}
          className="p-2 rounded bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 hover:border-teal-500 transition-colors group cursor-pointer text-left"
          title="Click to view & highlight in Discharge Summary"
        >
          <div className="flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400 mb-1">
            <span className="font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1">
              <FileText className="w-3 h-3 text-slate-400" />
              Discharge (p.{finding.dischargeEvidence.page})
            </span>
            <span className="text-teal-700 dark:text-teal-400 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 text-[9px] font-medium">
              <Eye className="w-2.5 h-2.5" /> View
            </span>
          </div>
          <blockquote className="text-[11px] text-slate-700 dark:text-slate-300 font-mono italic line-clamp-2">
            "{finding.dischargeEvidence.sourceText}"
          </blockquote>
        </div>
      </div>

      {/* Footer Notes & Review Button */}
      <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
          {finding.reviewerNotes ? (
            <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1 font-medium">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              {finding.reviewerNotes}
            </span>
          ) : (
            <span className="text-slate-400 italic">Unreviewed</span>
          )}
        </div>

        <button
          onClick={(e) => {
            e.stopPropagation();
            onOpenReviewModal(finding);
          }}
          className="px-2.5 py-1 rounded bg-teal-50 dark:bg-teal-950 text-teal-800 dark:text-teal-200 border border-teal-200 dark:border-teal-800 hover:bg-teal-100 dark:hover:bg-teal-900 text-xs font-medium transition-colors flex items-center gap-1"
        >
          <span>Record Decision</span>
          <ArrowRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
