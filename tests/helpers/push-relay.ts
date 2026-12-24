/**
 * Läuft nur in den Browsertests, vor dem gebauten Server. Was der an Google, Apple oder
 * Mozilla schickt, landet beim nachgebauten Push-Dienst auf diesem Rechner.
 */
const send = globalThis.fetch;
const OWN_HOSTS = ['localhost', '127.0.0.1'];

globalThis.fetch = (input, options) => {
  const url = new URL(input instanceof Request ? input.url : input);
  if (OWN_HOSTS.includes(url.hostname)) return send(input, options);
  return send(`${process.env.TEST_PUSH_URL}/?an=${encodeURIComponent(url.href)}`, options);
};
