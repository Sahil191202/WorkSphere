import { useId } from 'react';

function FieldWrapper({ id, label, required, hint, error, children }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-[12px] font-medium text-[var(--text-secondary)]">
          {label}
          {required && <span className="ml-0.5 text-[var(--danger)]">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p className="text-[12px] text-[var(--danger-text)]">{error}</p>
      ) : hint ? (
        <p className="text-[12px] text-[var(--text-muted)]">{hint}</p>
      ) : null}
    </div>
  );
}

const baseControlClasses =
  'w-full rounded-md border bg-[var(--surface)] text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none focus:border-[var(--primary)] disabled:opacity-55 disabled:bg-[var(--surface-subtle)]';

export function Input({
  label,
  required,
  hint,
  error,
  className = '',
  id: providedId,
  ...props
}) {
  const autoId = useId();
  const id = providedId || autoId;

  return (
    <FieldWrapper id={id} label={label} required={required} hint={hint} error={error}>
      <input
        id={id}
        required={required}
        className={`${baseControlClasses} h-9 px-3 ${
          error ? 'border-[var(--danger)]' : 'border-[var(--border)]'
        } ${className}`}
        {...props}
      />
    </FieldWrapper>
  );
}

export function Textarea({
  label,
  required,
  hint,
  error,
  rows = 3,
  className = '',
  id: providedId,
  ...props
}) {
  const autoId = useId();
  const id = providedId || autoId;

  return (
    <FieldWrapper id={id} label={label} required={required} hint={hint} error={error}>
      <textarea
        id={id}
        required={required}
        rows={rows}
        className={`${baseControlClasses} px-3 py-2 ${
          error ? 'border-[var(--danger)]' : 'border-[var(--border)]'
        } ${className}`}
        {...props}
      />
    </FieldWrapper>
  );
}

export function Select({
  label,
  required,
  hint,
  error,
  className = '',
  id: providedId,
  children,
  ...props
}) {
  const autoId = useId();
  const id = providedId || autoId;

  return (
    <FieldWrapper id={id} label={label} required={required} hint={hint} error={error}>
      <select
        id={id}
        required={required}
        className={`${baseControlClasses} h-9 px-2.5 ${
          error ? 'border-[var(--danger)]' : 'border-[var(--border)]'
        } ${className}`}
        {...props}
      >
        {children}
      </select>
    </FieldWrapper>
  );
}
