import type { ReactNode } from 'react';
import { Link } from '../lib/router.tsx';

/** Kopfzeile mit Rückweg, Titel und Platz für Aktionen */
export function Header({ title, back, children }: { title: string; back?: string; children?: ReactNode }) {
  return (
    <header className="header">
      {back && (
        <Link href={back} className="icon-button" aria-label="Zurück">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M15 5l-7 7 7 7" />
          </svg>
        </Link>
      )}
      <h1>{title}</h1>
      {children}
    </header>
  );
}

export function Logo({ size = 28 }: { size?: number }) {
  return <img src="/icon.svg" alt="" width={size} height={size} className="logo" />;
}

/** Einfache Seite mit Text und Formularen */
export function Page({ children }: { children: ReactNode }) {
  return <main className="page">{children}</main>;
}
