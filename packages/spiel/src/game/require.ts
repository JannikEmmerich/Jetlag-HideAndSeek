import { RuleError } from './rule-error.ts';
import { roleOf, type GameState, type Player, type Round } from './state.ts';

/** Voraussetzungen, die mehrere Regeln teilen */

export function requireSeeker(state: GameState, player: Player): void {
  if (roleOf(state, player) !== 'seeker') throw new RuleError('Das können nur die Suchenden.');
}

export function requireHider(state: GameState, player: Player, message: string): void {
  if (roleOf(state, player) !== 'hider') throw new RuleError(message);
}

/** Auch in der Endphase wird gesucht. */
export function requireSearch({ phase }: Round): void {
  if (phase === 'hiding') throw new RuleError('Das geht erst, wenn die Suche läuft.');
  if (phase === 'moving') {
    throw new RuleError('Das versteckte Team zieht gerade um. Das geht erst danach wieder.');
  }
}

export function requireStation({ station }: Round): void {
  if (!station) throw new RuleError('Das versteckte Team muss zuerst seine Haltestelle wählen.');
}

export function requireNoClaim({ claim }: Round): void {
  if (claim) throw new RuleError('Klärt zuerst, ob das versteckte Team gefunden ist.');
}

export function requireNoPause({ paused }: GameState): void {
  if (paused) throw new RuleError('Gerade ist Pause. Das geht erst danach wieder.');
}
