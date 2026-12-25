import { useState } from 'react';
import type { PreselectingTopic } from '@app/spiel';
import { Loading } from '../../../ui/controls.tsx';
import { usePlay } from '../play.tsx';
import { useRound } from '../round-context.ts';
import { useBoard } from '../use-board.ts';
import { optionText } from './wording.ts';

/** Lässt die Suchenden selbst wählen, womit verglichen wird, wenn die Vorauswahl nicht stimmt. */
export function OwnChoice({
  topic,
  onPick,
}: {
  topic: PreselectingTopic;
  onPick: (topic: PreselectingTopic) => void;
}) {
  const { own } = usePlay();
  const { terrain } = useRound();
  // Unterwegs ändert sich der Standort ständig. Die Liste soll trotzdem still stehen.
  const [at] = useState(own.position?.position);
  const options = useBoard('ownOptions', at ? [topic, at] : null);
  if (!at || !options) return <Loading label="Auswahl wird geladen" />;
  const { own: chosen, ...automatic } = topic;
  const isPlace = 'place' in topic;
  return (
    <div className="stack">
      <h3>{isPlace ? 'Was ist bei euch am nächsten?' : 'Wo seid ihr?'}</h3>
      {isPlace && <p>Was näher liegt als eure Wahl, zählt bei dieser Frage für niemanden.</p>}
      <ul className="list">
        {options.nearest.map((option) => {
          const { title, where } = optionText(topic, at, option, terrain);
          const { id } = option;
          const isPreselected = id === options.preselected;
          return (
            <li key={id}>
              <button
                type="button"
                className="list__open"
                onClick={() => onPick(isPreselected ? automatic : { ...automatic, own: id })}
              >
                <span className="list__name">
                  {title}
                  {isPreselected && <span className="tag">Vorauswahl</span>}
                  {id === chosen && <span className="tag">eure Wahl</span>}
                </span>
                <small>{where}</small>
              </button>
            </li>
          );
        })}
      </ul>
      <p className="muted">
        Stimmt nur dein Standort nicht, geh zurück und setz ihn von Hand. Fehlt hier etwas, kennt
        die App es nicht, dann fragt besser etwas anderes.
      </p>
    </div>
  );
}
