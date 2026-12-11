import React from "react";
import { useApp } from "../../context/AppContext";
import {
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Info,
  X,
} from "lucide-react";

export const ToastContainer: React.FC = () => {
  const { toasts, removeToast } = useApp();

  if (toasts.length === 0) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-5 right-5 z-50 flex flex-col gap-2 max-w-sm w-[calc(100%-2.5rem)] pointer-events-none"
    >
      {toasts.map((toast) => {
        let Icon = CheckCircle2;
        let borderClass =
          "border-emerald-200 bg-white text-emerald-800 shadow-md dark:border-emerald-800/80 dark:bg-emerald-950/90 dark:text-emerald-200";

        if (toast.type === "error") {
          Icon = AlertCircle;
          borderClass =
            "border-red-200 bg-white text-red-800 shadow-md dark:border-red-800/80 dark:bg-red-950/90 dark:text-red-200";
        } else if (toast.type === "warning") {
          Icon = AlertTriangle;
          borderClass =
            "border-amber-200 bg-white text-amber-800 shadow-md dark:border-amber-800/80 dark:bg-amber-950/90 dark:text-amber-200";
        } else if (toast.type === "info") {
          Icon = Info;
          borderClass =
            "border-slate-200 bg-white text-slate-800 shadow-md dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200";
        }

        return (
          <div
            key={toast.id}
            className={`pointer-events-auto flex items-start gap-3 p-3.5 rounded-lg border transition-all duration-200 animate-in slide-in-from-right-4 ${borderClass}`}
          >
            <Icon className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="flex-1 text-xs">
              <div className="font-semibold">{toast.title}</div>
              <div className="text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                {toast.message}
              </div>
            </div>
            <button
              onClick={() => removeToast(toast.id)}
              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 shrink-0 p-0.5"
              aria-label="Dismiss toast notification"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
