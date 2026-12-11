import React, { useState, useRef } from "react";
import { Modal } from "../ui/Modal";
import { Finding, ReviewStatus } from "../../types";
import { useApp } from "../../context/AppContext";
import {
  CheckCircle2,
  HelpCircle,
  MinusCircle,
  ShieldCheck,
  UserCheck,
} from "lucide-react";

interface ReviewDecisionModalProps {
  finding: Finding | null;
  isOpen: boolean;
  onClose: () => void;
}

export const ReviewDecisionModal: React.FC<ReviewDecisionModalProps> = ({
  finding,
  isOpen,
  onClose,
}) => {
  const { updateFindingReview, currentUser, addToast } = useApp();
  const [selectedStatus, setSelectedStatus] = useState<ReviewStatus>(
    finding?.reviewStatus || "unreviewed",
  );
  const [notes, setNotes] = useState(finding?.reviewerNotes || "");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  if (!finding) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStatus === "unreviewed" || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await updateFindingReview(finding.id, selectedStatus, notes.trim());
      onClose();
    } catch (e) {
      addToast({
        type: "error",
        title: "Review not saved",
        message: String(e),
      });
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => {
        if (!submitting.current) onClose();
      }}
      title="Record review decision"
      subtitle={`Rule: ${finding.ruleId} | Case: ${finding.caseId}`}
      maxWidth="max-w-xl"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Finding Summary Card */}
        <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs">
          <div className="font-semibold text-slate-900 dark:text-slate-100 text-sm mb-1">
            {finding.title}
          </div>
          <div className="text-slate-600 dark:text-slate-300 leading-relaxed">
            {finding.description}
          </div>
        </div>

        {/* Status Selection */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
            Classification Decision <span className="text-red-500">*</span>
          </label>
          <div className="space-y-2">
            {/* Expected Change */}
            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                selectedStatus === "expected_change"
                  ? "bg-emerald-50/70 border-emerald-500 text-emerald-950 dark:bg-emerald-950/40 dark:border-emerald-600 dark:text-emerald-100 ring-1 ring-emerald-500/40"
                  : "bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              <input
                type="radio"
                name="reviewStatus"
                value="expected_change"
                checked={selectedStatus === "expected_change"}
                onChange={() => setSelectedStatus("expected_change")}
                className="mt-0.5 accent-emerald-600"
              />
              <div>
                <div className="font-semibold text-xs flex items-center gap-1.5 text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  Expected Change (Documented Physician Modification)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  The clinical discrepancy represents an intentional adjustment
                  made during hospitalization and documented by the physician.
                </div>
              </div>
            </label>

            {/* Requires Clarification */}
            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                selectedStatus === "requires_clarification"
                  ? "bg-amber-50/70 border-amber-500 text-amber-950 dark:bg-amber-950/40 dark:border-amber-600 dark:text-amber-100 ring-1 ring-amber-500/40"
                  : "bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              <input
                type="radio"
                name="reviewStatus"
                value="requires_clarification"
                checked={selectedStatus === "requires_clarification"}
                onChange={() => setSelectedStatus("requires_clarification")}
                className="mt-0.5 accent-amber-600"
              />
              <div>
                <div className="font-semibold text-xs flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
                  <HelpCircle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                  Requires Clarification (Potential Clinical Safety Conflict)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  Unexplained discrepancy or serious allergy/medication
                  contradiction that must be verified with the attending
                  physician before discharge.
                </div>
              </div>
            </label>

            {/* Not Applicable */}
            <label
              className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                selectedStatus === "not_applicable"
                  ? "bg-slate-100 border-slate-400 text-slate-900 dark:bg-slate-800 dark:border-slate-600 dark:text-slate-100 ring-1 ring-slate-400"
                  : "bg-white dark:bg-slate-800/60 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300"
              }`}
            >
              <input
                type="radio"
                name="reviewStatus"
                value="not_applicable"
                checked={selectedStatus === "not_applicable"}
                onChange={() => setSelectedStatus("not_applicable")}
                className="mt-0.5 accent-slate-600"
              />
              <div>
                <div className="font-semibold text-xs flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                  <MinusCircle className="w-3.5 h-3.5 text-slate-500" />
                  Not Applicable (Rule Boundary / False Positive)
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
                  The rule matched on synonymous or non-conflicting terminology
                  that does not represent a true clinical discrepancy.
                </div>
              </div>
            </label>
          </div>
        </div>

        {/* Clinical Notes Input */}
        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-1.5">
            Reviewer notes
          </label>
          <textarea
            aria-label="Reviewer notes"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Document reason for decision, physician consultation, or specific clinical rationale..."
            rows={3}
            className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
          />
        </div>

        {/* Identity Stamp */}
        <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-800 flex flex-wrap gap-2 items-center justify-between text-xs text-slate-600 dark:text-slate-400">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>
              Reviewer:{" "}
              <strong className="text-slate-900 dark:text-slate-200">
                {currentUser.name}
              </strong>
            </span>
          </div>
          <div className="text-[11px] font-mono text-slate-400">
            Role: {currentUser.role}
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 transition-colors"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || selectedStatus === "unreviewed"}
            className="px-5 py-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-xs font-semibold text-white shadow-2xs transition-colors flex items-center gap-1.5"
          >
            <ShieldCheck className="w-4 h-4" />
            {busy ? "Saving…" : "Save decision"}
          </button>
        </div>
      </form>
    </Modal>
  );
};
