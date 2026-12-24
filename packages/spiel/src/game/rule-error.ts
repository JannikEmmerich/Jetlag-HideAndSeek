/** Aktion, die gerade nicht erlaubt ist. Die Meldung erscheint so auf dem Handy. */
export class RuleError extends Error {
  override name = 'RuleError';
}
