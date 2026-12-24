/**
 * Schlägt jede Sekunde. Steckt das Fenster hinter einem anderen, laufen die Timer der Seite
 * nur noch einmal pro Minute. Die eines Workers bremst der Browser nicht.
 */
setInterval(() => self.postMessage(null), 1_000);
