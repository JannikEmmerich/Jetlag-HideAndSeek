/** Fehler mit einer Meldung, die der Host so lesen kann. */
export class ImportError extends Error {
  override name = 'ImportError';
}
