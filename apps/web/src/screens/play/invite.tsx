import { isReachable, joinLink } from '../../game/links.ts';
import { formatCode } from '../../lib/format.ts';
import { Notice } from '../../ui/controls.tsx';
import { LinkCard } from '../../ui/link-card.tsx';
import { usePlay } from './play.tsx';

/** QR-Code, Link und Spielcode zum Mitspielen */
export function Invite({ code }: { code: string }) {
  const { info } = usePlay();
  const link = joinLink(info, code);
  return (
    <div className="stack">
      <LinkCard title={`Mitspielen bei ${info.name}`} url={link} button="Link teilen" />
      <p className="invite__code">
        <span className="muted">Spielcode</span> <strong>{formatCode(code)}</strong>
      </p>
      {!isReachable(link) && (
        <Notice kind="warning">
          Andere Geräte erreichen diese Adresse nicht. Verbinde den Rechner mit dem WLAN und öffne
          die App dort über seine Netzwerkadresse.
        </Notice>
      )}
    </div>
  );
}
