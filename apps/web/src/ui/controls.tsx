import { useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode } from 'react';
import type { Line } from '@app/spiel';
import { lineColours } from '../lib/format.ts';

/** Wiederkehrende Bausteine der Oberfläche */

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'main' | 'plain' | 'danger';
  busy?: boolean;
};

export function Button({ variant = 'plain', busy = false, disabled, className = '', children, ...props }: ButtonProps) {
  return (
    <button
      type="button"
      className={`button button--${variant} ${className}`}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      {...props}
    >
      {busy && <span className="spinner" aria-hidden="true" />}
      {children}
    </button>
  );
}

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  /** Sichtbare Beschriftung oder, mit `hideLabel`, nur für Vorleseprogramme */
  label: ReactNode;
  hint?: ReactNode;
  hideLabel?: boolean;
}

export function Switch({ checked, onChange, label, hint, hideLabel = false }: SwitchProps) {
  return (
    <label className={hideLabel ? 'switch switch--bare' : 'switch'}>
      <span className={hideLabel ? 'visually-hidden' : 'switch__text'}>
        {label}
        {hint && <small>{hint}</small>}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
    </label>
  );
}

/** Auswahl zum Antippen, zum Beispiel für Verkehrsmittel */
export function Chip({ checked, onChange, children }: Pick<SwitchProps, 'checked' | 'onChange'> & { children: ReactNode }) {
  return (
    <label className="chip">
      <input
        type="checkbox"
        className="visually-hidden"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span className="chip__mark" aria-hidden="true" />
      {children}
    </label>
  );
}

/** Genau eine Möglichkeit aus wenigen */
export function Choice<T extends string | number>({
  label,
  hideLabel = false,
  value,
  options,
  onChange,
}: {
  label: string;
  hideLabel?: boolean;
  value: T | null;
  options: { value: T; text: ReactNode }[];
  onChange: (value: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="chips">
      <legend className={hideLabel ? 'visually-hidden' : 'field__label'}>{label}</legend>
      {options.map((option) => (
        <label key={option.value} className="chip">
          <input
            type="radio"
            name={name}
            className="visually-hidden"
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          <span className="chip__mark" aria-hidden="true" />
          {option.text}
        </label>
      ))}
    </fieldset>
  );
}

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <input className="input" {...props} />
      {hint && <small>{hint}</small>}
    </label>
  );
}

export function Notice({ kind = 'info', children }: { kind?: 'info' | 'warning' | 'error'; children: ReactNode }) {
  return (
    <div className={`notice notice--${kind}`} role={kind === 'error' ? 'alert' : undefined}>
      {children}
    </div>
  );
}

export function Loading({ label = 'Wird geladen' }: { label?: string }) {
  return (
    <p className="loading" role="status">
      <span className="spinner" aria-hidden="true" />
      {label}
    </p>
  );
}

export function LineBadge({ line }: { line: Line }) {
  return (
    <span className="badge" style={lineColours(line)}>
      {line.ref}
    </span>
  );
}

const byNumber = new Intl.Collator('de', { numeric: true }).compare;

export function LineBadges({ lines }: { lines: Line[] }) {
  // Mehrere OSM-Linien mit gleicher Nummer und Farbe sehen gleich aus, eine reicht.
  const unique = new Map(lines.map((line) => [`${line.ref} ${line.colour}`, line]));
  const sorted = [...unique.values()].sort((a, b) => byNumber(a.ref, b.ref));
  return (
    <span className="badges">
      {sorted.map((line) => (
        <LineBadge key={line.id} line={line} />
      ))}
    </span>
  );
}
