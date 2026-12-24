import { useMemo, useState } from 'react';
import { encode } from 'uqr';
import { shareLink } from '../lib/share.ts';
import { Button } from './controls.tsx';

/** Adresse zum Abscannen und Teilen */
export function LinkCard({ title, url, button }: { title: string; url: string; button: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);
  const share = async () => {
    const done = await shareLink(title, url);
    setResult(done === 'shared' ? null : done);
  };
  return (
    <div className="link-card">
      <QrCode text={url} label={title} />
      <Button onClick={() => void share()}>{button}</Button>
      <p className="muted link-card__url">{url}</p>
      <p role="status">
        {result === 'copied' && 'Link kopiert.'}
        {result === 'failed' && 'Kopieren geht hier nicht. Halte den Link gedrückt.'}
      </p>
    </div>
  );
}

/** Rand aus vier hellen Feldern, den Lesegeräte brauchen */
const QUIET_ZONE = 4;

function QrCode({ text, label }: { text: string; label: string }) {
  const { path, size } = useMemo(() => {
    const code = encode(text, { ecc: 'M', border: QUIET_ZONE });
    const dark = code.data.flatMap((row, y) =>
      row.flatMap((on, x) => (on ? [`M${x} ${y}h1v1h-1z`] : [])),
    );
    return { path: dark.join(''), size: code.size };
  }, [text]);
  return (
    <svg
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label={`QR-Code: ${label}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#ffffff" />
      <path d={path} fill="#0b1716" />
    </svg>
  );
}
