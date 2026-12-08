import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";

export interface ToastMessage {
  id: string;
  tone: "success" | "error" | "info";
  title: string;
  description?: string;
}

interface ToastStackProps {
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}

export function ToastStack({ toasts, onDismiss }: ToastStackProps) {
  if (toasts.length === 0) return null;

  return (
    <div className="toast-stack" role="status" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast-item toast-${t.tone}`}>
          <span className="toast-icon">
            {t.tone === "success" && <CheckCircle2 size={16} />}
            {t.tone === "error" && <AlertCircle size={16} />}
            {t.tone === "info" && <Info size={16} />}
          </span>
          <div className="toast-body">
            <div className="toast-title">{t.title}</div>
            {t.description && (
              <div className="toast-desc">{t.description}</div>
            )}
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={() => onDismiss(t.id)}
            aria-label="Dismiss notification"
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
