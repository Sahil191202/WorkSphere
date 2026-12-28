const TONE_CLASSES = {
  neutral: 'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border)]',
  primary: 'bg-[var(--primary-subtle)] text-[var(--primary-text)] border-transparent',
  success: 'bg-[var(--success-subtle)] text-[var(--success-text)] border-transparent',
  warning: 'bg-[var(--warning-subtle)] text-[var(--warning-text)] border-transparent',
  danger: 'bg-[var(--danger-subtle)] text-[var(--danger-text)] border-transparent',
  info: 'bg-[var(--info-subtle)] text-[var(--info-text)] border-transparent',
};

export function Badge({ tone = 'neutral', className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium border whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
