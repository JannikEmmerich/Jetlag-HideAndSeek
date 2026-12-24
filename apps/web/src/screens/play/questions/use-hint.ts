import type { Question } from '@app/spiel';
import type { Hint } from '../../../game/board.ts';
import { usePlay } from '../play.tsx';
import { useRound, type InRound } from '../round-context.ts';
import { useBoard } from '../use-board.ts';

/** Vorschlag für die Antwort auf eine offene Frage. Den Standort dafür kennt nur dieses Handy. */
export function useHint(view: InRound, question: Question | undefined): Hint | null {
  const { own } = usePlay();
  const { chosen } = useRound();
  const { position, accuracyM } = own.position ?? {};
  const me = position ? { position, accuracyM: accuracyM ?? null } : null;
  const wanted = view.role === 'hider' && question?.status === 'open';
  const asked = wanted && { topic: question.topic, at: question.at, from: question.from };
  const { zoneRadiusM } = view.settings;
  return useBoard('hint', asked ? [zoneRadiusM, asked, me, chosen?.id ?? null] : null);
}
