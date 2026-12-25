import {
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type TextareaHTMLAttributes,
} from 'react';
import type { Line, Team } from '@app/spiel';
import { lineColours, teamColour } from '../lib/format.ts';

/** Wiederkehrende Bausteine der Oberfläche */

export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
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
export function Chip({
  checked,
  onChange,
  mark = <span className="chip__mark" aria-hidden="true" />,
  children,
}: Pick<SwitchProps, 'checked' | 'onChange'> & {
  /** Zeichen vor dem Text, sonst ein Kreis zum Ankreuzen */
  mark?: ReactNode;
  children: ReactNode;
}) {
  return (
    <label className="chip">
      <input
        type="checkbox"
        className="visually-hidden"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      {mark}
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

/** Zahl mit Grenzen. Während des Tippens darf das Feld auch leer sein. */
export function NumberField({
  value,
  onChange,
  ...props
}: Omit<Parameters<typeof Field>[0], 'value' | 'onChange'> & {
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field
      type="number"
      inputMode="numeric"
      required
      step={1}
      {...props}
      value={Number.isNaN(value) ? '' : value}
      onChange={(event) => onChange(event.target.valueAsNumber)}
    />
  );
}

export function TextField({
  label,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { label: string }) {
  return (
    <label className="field">
      <span className="field__label">{label}</span>
      <textarea className="input" rows={3} {...props} />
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

const ICONS = {
  back: 'M15 5l-7 7l7 7',
  close: 'M6 6l12 12M18 6L6 18',
  menu: 'M4 7h16M4 12h16M4 17h16',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  edit: 'M5 19l1-4L16.5 4.5l3 3L9 18z',
  locate: 'M12 4v3M12 17v3M4 12h3M17 12h3M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6',
  area: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
};

/** Knopf ohne sichtbaren Text. `label` lesen Vorleseprogramme vor. */
export function IconButton({
  icon,
  label,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { icon: keyof typeof ICONS; label: string }) {
  return (
    <button type="button" className={`icon-button ${className}`} aria-label={label} {...props}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d={ICONS[icon]} />
      </svg>
    </button>
  );
}

/** Teamname mit Farbpunkt. Die Farbe allein sagt nie, wer gemeint ist. */
export function TeamName({ team }: { team: Team }) {
  return (
    <span className="team-name">
      <span className="dot" style={{ background: teamColour(team) }} aria-hidden="true" />
      {team.name}
    </span>
  );
}
