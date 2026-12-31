import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { SourceSpec } from '@app/import';
import {
  APP_NAME,
  editsSchema,
  importRequestSchema,
  importStartSchema,
  regionNameSchema,
  RuleError,
  slug,
  type AppConfig,
  type AppInfo,
  type SetupInfo,
} from '@app/spiel';
import { HostAuth } from './auth.ts';
import type { Db } from './db.ts';
import { OWN_NETWORK, type Env } from './env.ts';
import { GameHub } from './games/hub.ts';
import { addHostRoutes, addPlayerRoutes } from './games/routes.ts';
import { acceptSockets } from './games/sockets.ts';
import { HttpError, parseInput } from './http-error.ts';
import { createJob, ImportRunner, listExtracts } from './imports.ts';
import { addInstallRoutes, lanAddress } from './install.ts';
import { Nominatim } from './nominatim.ts';
import { post, PushSender, type Post } from './push.ts';
import { RegionStore } from './regions.ts';
import { systemTime, type Time } from './time.ts';

export interface AppOptions {
  env: Env;
  config: AppConfig;
  db: Db;
  /** Gebaute Oberfläche, fehlt in der Entwicklung */
  webDir?: string;
  /** Gebautes Import-Skript */
  scriptFile?: string;
  logger?: boolean;
  /**
   * Nur Tests geben Uhr, Zufall und den Weg zu den Push-Diensten selbst vor. Sie starten auch
   * viele Server und machen sich das Prüfen des Passworts dabei billig, siehe auth.ts.
   */
  time?: Time;
  random?: (size: number) => Buffer;
  sendPush?: Post;
  passwordCost?: number;
}

const HOST_COOKIE = 'host';
const MINUTE_MS = 60_000;
const HALF_YEAR_S = 180 * 86_400;
/** Mehr nimmt der Server nur vom Host an. Sonst könnte ihm jeder den Speicher füllen. */
const MAX_REQUEST_BYTES = 16 * 1024;
/** So viel muss auch ein Proxy davor durchlassen, siehe docs/etappe-5.md. */
const MAX_UPLOAD_BYTES = 60 * 1024 * 1024;

/**
 * Nur diesen glaubt die App, von welcher Adresse jemand kommt. Alle anderen könnten sich bei
 * jedem falschen Passwort eine neue ausdenken und so der Sperre entgehen.
 */
function trustedProxies(proxies: string[]): string[] {
  const own = Object.values(networkInterfaces())
    .flatMap((entries) => entries ?? [])
    .flatMap(({ cidr }) => cidr ?? []);
  return ['loopback', ...proxies.flatMap((proxy) => (proxy === OWN_NETWORK ? own : proxy))];
}

/**
 * Ob der Browser HTTPS benutzt. Das glaubt die App auch einem Proxy, den sie nicht kennt: Wer
 * lügt, ändert nur die Antwort an sich selbst.
 */
const usesHttps = ({ protocol, headers }: FastifyRequest) =>
  protocol === 'https' || headers['x-forwarded-proto'] === 'https';

export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const { env, config, db, time = systemTime, random = randomBytes } = options;
  const extractDir = join(env.dataDir, 'auszuege');
  await mkdir(extractDir, { recursive: true });

  const app = Fastify({
    logger: options.logger ? { level: 'warn' } : false,
    bodyLimit: MAX_REQUEST_BYTES,
    // Wer mittendrin aufhört zu senden oder zu lesen, belegt nicht für immer Speicher.
    requestTimeout: 10 * MINUTE_MS,
    connectionTimeout: 5 * MINUTE_MS,
    trustProxy: trustedProxies(env.proxies),
    // Browser halten Verbindungen auf Vorrat offen. Darauf soll das Beenden nicht warten.
    forceCloseConnections: true,
  });
  const auth = new HostAuth(db, env.hostPassword, time.now, options.passwordCost);
  const regions = new RegionStore(db, random);
  const imports = new ImportRunner(regions, (message) => app.log.error(message));
  const nominatim = env.nominatimUrl
    ? new Nominatim({ url: env.nominatimUrl, userAgent: env.userAgent, db })
    : null;
  const push = new PushSender({ db, time, random, post: options.sendPush ?? post });
  const hub = new GameHub({
    db,
    regions,
    push,
    sizes: config.sizes,
    time,
    random,
    onError: (message) => app.log.error(message),
  });
  const closeSockets = acceptSockets({
    server: app.server,
    hub,
    time,
    onError: (error) => app.log.error(error),
  });
  app.addHook('preClose', async () => {
    hub.close();
    closeSockets();
  });
  app.addHook('onClose', () => imports.clear());

  await app.register(cookie);
  app.addContentTypeParser(
    'application/octet-stream',
    { parseAs: 'buffer' },
    (_request, body, done) => done(null, body),
  );

  const mapOrigin = new URL(env.mapStyle).origin;
  /** Nicht jeder Browser zählt WebSockets zu 'self'. Ein seltsamer Hostname bleibt draußen. */
  const socketSources = (host = '') =>
    /^[\w.:[\]-]+$/.test(host) ? ` ws://${host} wss://${host}` : '';
  const csp = (host?: string) => [
    "default-src 'self'",
    `connect-src 'self' ${mapOrigin}${socketSources(host)}`,
    `img-src 'self' data: blob: ${mapOrigin}`,
    "style-src 'self' 'unsafe-inline'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

  let hinted = false;
  app.addHook('onRequest', async (request, reply) => {
    // Glaubt die App dem Absender, steht hinter dessen Adresse noch die weitergereichte.
    if (!hinted && request.headers['x-forwarded-for'] && request.ips?.length === 1) {
      hinted = true;
      const from = request.ip.replace('::ffff:', '');
      app.log.warn(`Ist ${from} dein Reverse Proxy? Dann trag PROXY_ADRESSE=${from} in .env ein.`);
    }
    // Ohne HTTPS gibt es kein GPS. Caddy leitet selbst um, der Tunnel von Cloudflare nicht.
    if (request.headers['x-forwarded-proto'] === 'http') {
      return reply.redirect(`https://${request.headers.host}${request.url}`, 308);
    }
    reply.headers({
      'Content-Security-Policy': csp(request.headers.host),
      'X-Content-Type-Options': 'nosniff',
      // Der Kartenserver muss nicht erfahren, von welcher Adresse die App kommt.
      'Referrer-Policy': 'no-referrer',
      'Permissions-Policy': 'geolocation=(self), camera=(self), microphone=()',
    });
    if (request.url.startsWith('/api/')) reply.header('Cache-Control', 'no-store');
    if (usesHttps(request)) {
      // Danach fragt der Browser gar nicht erst ohne HTTPS an, auch nicht in fremdem WLAN.
      reply.header('Strict-Transport-Security', `max-age=${HALF_YEAR_S}`);
    }
    // Fremde Seiten dürfen im Namen des Hosts nichts auslösen.
    const site = request.headers['sec-fetch-site'];
    if (!['GET', 'HEAD'].includes(request.method) && site && site !== 'same-origin') {
      throw new HttpError(403, 'Diese Anfrage kam von einer anderen Seite.');
    }
  });

  app.setErrorHandler((error: Error & { statusCode?: number; code?: string }, _request, reply) => {
    if (error instanceof HttpError) {
      return reply.code(error.statusCode).send({ message: error.message });
    }
    if (error instanceof RuleError) return reply.code(409).send({ message: error.message });
    if (error.code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send({ message: 'Die Datei ist zu groß.' });
    }
    if (error.statusCode && error.statusCode < 500) {
      return reply.code(error.statusCode).send({ message: 'Der Server hat die Anfrage nicht verstanden.' });
    }
    app.log.error(error);
    return reply.code(500).send({
      message: 'Auf dem Server ist ein Fehler aufgetreten. Einzelheiten stehen im Protokoll.',
    });
  });

  const isHost = (request: FastifyRequest) => auth.isValid(request.cookies[HOST_COOKIE]);

  /** Hinter einem Proxy und in einem Container wäre die Adresse falsch. Dort ist `ip` eine andere. */
  const lanOrigin = (request: FastifyRequest) => {
    const direct =
      ['127.0.0.1', '::ffff:127.0.0.1', '::1'].includes(request.ip) &&
      ['localhost', '127.0.0.1', '[::1]'].includes(request.hostname);
    if (!options.webDir || !direct) return null;
    const address = lanAddress();
    const { port } = app.server.address() as AddressInfo;
    return address && `http://${address}:${port}`;
  };

  app.get('/api/info', (request): AppInfo => ({
    name: APP_NAME,
    host: isHost(request),
    mapStyle: env.mapStyle,
    sizes: config.sizes,
    pushKey: push.publicKey,
    lanOrigin: lanOrigin(request),
  }));

  app.post('/api/login', async (request, reply) => {
    if (auth.isBlocked(request.ip)) {
      throw new HttpError(429, 'Zu viele Versuche. Warte zehn Minuten.');
    }
    const { password } = parseInput(z.object({ password: z.string().max(200) }), request.body);
    const token = auth.login(password, request.ip);
    if (!token) throw new HttpError(401, 'Das Passwort stimmt nicht.');
    reply.setCookie(HOST_COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'strict',
      secure: usesHttps(request),
      maxAge: auth.cookieMaxAge,
    });
    return { ok: true };
  });

  app.post('/api/logout', async (request, reply) => {
    const token = request.cookies[HOST_COOKIE];
    if (token) auth.logout(token);
    reply.clearCookie(HOST_COOKIE, { path: '/' });
    return { ok: true };
  });

  addPlayerRoutes(app, { hub, regions, time, isHost });
  addInstallRoutes(app, options.webDir);

  // Alles Weitere darf nur der Host, auch große Dateien schicken.
  await app.register(async (host) => {
    host.addHook('onRoute', (route) => {
      route.bodyLimit = MAX_UPLOAD_BYTES;
    });
    host.addHook('onRequest', async (request) => {
      if (!isHost(request)) throw new HttpError(401, 'Bitte melde dich als Host an.');
    });
    addHostRoutes(host, hub);

    host.get('/api/setup', async (): Promise<SetupInfo> => ({
      modes: config.modes.map(({ id, name, always }) => ({ id, name, always })),
      placeTypes: config.placeTypes.map(({ id, name, plural, reference }) => ({
        id,
        name,
        plural,
        reference,
      })),
      countries: config.countries,
      search: nominatim !== null,
      overpass: new URL(env.overpassUrl).host,
      extracts: await listExtracts(extractDir),
    }));

    const searchOrFail = () => {
      if (nominatim) return nominatim;
      throw new HttpError(404, 'Die Ortssuche ist auf diesem Server nicht eingerichtet.');
    };

    host.get('/api/search', async (request) => {
      const { q } = parseInput(z.object({ q: z.string().trim().min(2).max(200) }), request.query);
      return searchOrFail().search(q);
    });

    host.get('/api/outline/:osm', async (request) => {
      const { osm } = parseInput(z.object({ osm: z.string().regex(/^[NWR]\d{1,18}$/) }), request.params);
      return searchOrFail().outline(osm);
    });

    host.get('/api/import', () => imports.state);

    host.post('/api/import', async (request) => {
      const { request: wanted, source } = parseInput(importStartSchema, request.body);
      let spec: SourceSpec;
      if (source.kind === 'extract') {
        const known = await listExtracts(extractDir);
        if (!known.some((e) => e.file === source.file)) {
          throw new HttpError(404, 'Diesen OSM-Auszug gibt es auf dem Server nicht mehr.');
        }
        spec = { kind: 'extract', path: join(extractDir, source.file) };
      } else {
        spec = { kind: 'overpass', endpoint: env.overpassUrl, userAgent: env.userAgent };
      }
      imports.start(createJob(wanted, config), spec);
      return imports.state;
    });

    host.delete('/api/import', async () => {
      await imports.clear();
      return imports.state;
    });

    host.post('/api/job', async (request, reply) => {
      const job = createJob(parseInput(importRequestSchema, request.body), config);
      return sendFile(reply, `auftrag-${slug(job.name)}.json`, JSON.stringify(job));
    });

    host.get('/api/import-script', async (_request, reply) => {
      const { scriptFile } = options;
      if (!scriptFile || !existsSync(scriptFile)) {
        throw new HttpError(404, 'Das Skript fehlt. Baue es mit „npm run build“.');
      }
      return reply
        .type('text/javascript')
        .header('Content-Disposition', 'attachment; filename="gebiet-import.mjs"')
        .send(await readFile(scriptFile));
    });

    host.get('/api/regions', () => regions.list());

    host.post('/api/regions', async (request) => {
      if (!Buffer.isBuffer(request.body) || request.body.length === 0) {
        throw new HttpError(400, 'Die Datei ist leer.');
      }
      return regions.addFile(request.body);
    });

    host.get<{ Params: { id: string } }>('/api/regions/:id', (request) =>
      regions.get(request.params.id),
    );

    host.get<{ Params: { id: string } }>('/api/regions/:id/data', (request, reply) =>
      reply
        .type('application/json')
        .headers({
          'Content-Encoding': 'gzip',
          // Importdaten ändern sich nie, ein neuer Import bekommt eine neue Kennung.
          'Cache-Control': 'private, max-age=31536000, immutable',
        })
        .send(regions.packedData(request.params.id)),
    );

    host.get<{ Params: { id: string } }>('/api/regions/:id/file', async (request, reply) => {
      const { name, file } = await regions.exportFile(request.params.id);
      return sendFile(reply, `gebiet-${slug(name)}.json.gz`, file);
    });

    host.put<{ Params: { id: string } }>('/api/regions/:id/edits', async (request) =>
      regions.setEdits(request.params.id, parseInput(editsSchema, request.body)),
    );

    host.patch<{ Params: { id: string } }>('/api/regions/:id', (request) => {
      const { name } = parseInput(z.object({ name: regionNameSchema }), request.body);
      return regions.rename(request.params.id, name);
    });

    host.delete<{ Params: { id: string } }>('/api/regions/:id', (request) => {
      regions.remove(request.params.id);
      return { ok: true };
    });
  });

  if (options.webDir) {
    await app.register(fastifyStatic, {
      root: options.webDir,
      setHeaders: (reply, path) => {
        // Dateien mit Prüfsumme im Namen ändern sich nie, die Startseite dagegen schon.
        const fixed = path.includes('/assets/') || path.includes('\\assets\\');
        reply.header('Cache-Control', fixed ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    const isPage = request.method === 'GET' && !request.url.startsWith('/api/');
    if (isPage && options.webDir && !/\.\w+$/.test(request.url.split('?')[0])) {
      return reply.sendFile('index.html');
    }
    return reply.code(404).send({ message: 'Diese Adresse gibt es nicht.' });
  });

  return app;
}

function sendFile(reply: FastifyReply, name: string, content: string | Buffer) {
  return reply
    .type('application/octet-stream')
    .header('Content-Disposition', `attachment; filename="${name}"`)
    .send(content);
}
