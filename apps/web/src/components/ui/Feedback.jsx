import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { create } from 'zustand';

export const useToastStore = create((set) => ({
  toasts: [],
  push: ({ type = 'info', message }) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts, { id, type, message }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 4000);
  },
  dismiss: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),
}));

export function ToastViewport() {
  const toasts = useToastStore((s) => s.toasts);
  const dismiss = useToastStore((s) => s.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none px-4 sm:px-0">
      {toasts.map((t) => {
        const Icon =
          t.type === 'success' ? CheckCircle2 : t.type === 'error' ? AlertCircle : Info;
        const iconColor =
          t.type === 'success'
            ? 'text-[var(--success)]'
            : t.type === 'error'
            ? 'text-[var(--danger)]'
            : 'text-[var(--primary)]';

        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-2.5 rounded-lg border border-[var(--border)] bg-[var(--surface-elevated)] px-3.5 py-3 shadow-[var(--shadow-md)] text-[13px] text-[var(--text-primary)]"
          >
            <Icon className={`h-4 w-4 shrink-0 mt-0.5 ${iconColor}`} />
            <span className="flex-1">{t.message}</span>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              className="text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

export function AlertBanner({ tone = 'danger', title, message, action }) {
  const styles =
    tone === 'warning'
      ? 'border-[var(--warning)]/30 bg-[var(--warning-subtle)] text-[var(--warning-text)]'
      : tone === 'info'
      ? 'border-[var(--info)]/30 bg-[var(--info-subtle)] text-[var(--info-text)]'
      : tone === 'success'
      ? 'border-[var(--success)]/30 bg-[var(--success-subtle)] text-[var(--success-text)]'
      : 'border-[var(--danger)]/30 bg-[var(--danger-subtle)] text-[var(--danger-text)]';

  return (
    <div className={`flex items-start justify-between gap-3 rounded-md border px-3.5 py-2.5 text-[13px] ${styles}`}>
      <div className="space-y-0.5">
        {title && <p className="font-medium">{title}</p>}
        <p>{message}</p>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ icon: Icon, title, description, action }) {
  return (
    <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--surface)] px-6 py-10 text-center">
      {Icon && (
        <div className="mx-auto mb-3 flex h-9 w-9 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
          <Icon className="h-4 w-4" />
        </div>
      )}
      <h3 className="text-[14px] font-medium text-[var(--text-primary)]">{title}</h3>
      {description && (
        <p className="mx-auto mt-1 max-w-sm text-[13px] text-[var(--text-muted)]">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }) {
  return (
    <div
      className={`animate-pulse rounded bg-[var(--surface-subtle)] ${className}`}
      aria-hidden="true"
    />
  );
}
