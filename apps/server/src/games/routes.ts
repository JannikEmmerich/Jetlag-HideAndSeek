import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  joinRequestSchema,
  newGameSchema,
  photoRequestSchema,
  pushTargetSchema,
  type AccessInfo,
  type JoinInfo,
  type JoinResult,
  type RegionEdits,
} from '@app/spiel';
import { FailureLimit } from '../failure-limit.ts';
import { HttpError, parseInput } from '../http-error.ts';
import { cleanPhoto } from '../photos.ts';
import type { RegionStore } from '../regions.ts';
import type { Time } from '../time.ts';
import type { GameHub } from './hub.ts';

/** So viele falsche Spielcodes sind je Adresse in zehn Minuten erlaubt. */
const MAX_WRONG_CODES = 20;
const MAX_PHOTO_BYTES = 15 * 1024 * 1024;

/** Spiele anlegen und verwalten. Gehört in den Bereich, den nur der Host erreicht. */
export function addHostRoutes(app: FastifyInstance, hub: GameHub): void {
  app.get('/api/games', () => hub.list());

  app.post('/api/games', (request): JoinResult & { code: string } =>
    hub.create(parseInput(newGameSchema, request.body)),
  );

  app.delete<{ Params: { id: string } }>('/api/games/:id', (request) => {
    hub.remove(request.params.id);
    return { ok: true };
  });
}

export interface PlayerRouteOptions {
  hub: GameHub;
  regions: RegionStore;
  time: Time;
  isHost: (request: FastifyRequest) => boolean;
}

/** Beitritt und Gebietsdaten für alle, die mitspielen */
export function addPlayerRoutes(app: FastifyInstance, options: PlayerRouteOptions): void {
  const { hub, regions, time, isHost } = options;
  const wrongCodes = new FailureLimit(MAX_WRONG_CODES, time.now);

  /** Sechs Ziffern sind schnell durchprobiert, deshalb zählt jeder falsche Code. */
  const withCode = <T>(request: FastifyRequest, use: () => T): T => {
    if (wrongCodes.isBlocked(request.ip)) {
      throw new HttpError(429, 'Zu viele falsche Spielcodes. Warte zehn Minuten.');
    }
    try {
      return use();
    } catch (error) {
      if (error instanceof HttpError && error.statusCode === 404) wrongCodes.add(request.ip);
      throw error;
    }
  };

  app.get('/api/join/:code', (request): JoinInfo => {
    const { code } = parseInput(joinRequestSchema.pick({ code: true }), request.params);
    return withCode(request, () => hub.joinInfo(code));
  });

  app.post('/api/join', (request): JoinResult => {
    const wanted = parseInput(joinRequestSchema, request.body);
    return withCode(request, () => hub.join(wanted, isHost(request)));
  });

  const accessOf = (request: FastifyRequest) => {
    const key = /^Bearer ([\w-]+)$/.exec(request.headers.authorization ?? '')?.[1];
    const found = key ? hub.find(key) : null;
    if (!found) throw new HttpError(403, 'Diesen Zugang gibt es nicht mehr.');
    return found;
  };

  // Das fragt ein Gerät, das einen persönlichen Link zum ersten Mal öffnet.
  app.get('/api/play/access', (request): AccessInfo => {
    const { game, player } = accessOf(request);
    const { code, map, players } = game.state;
    return { name: players.find((p) => p.id === player)!.name, code, region: map.name };
  });

  // Beide Adressen enthalten die Kennung des Inhalts. Er ändert sich also nie, und das
  // Handy muss ihn nur einmal laden.
  const FOREVER = 'private, max-age=31536000, immutable';

  app.get('/api/play/region/:region', (request, reply) => {
    const { region } = parseInput(z.object({ region: z.string() }), request.params);
    if (accessOf(request).game.regionId !== region) throw outdated();
    return reply
      .type('application/json')
      .headers({ 'Content-Encoding': 'gzip', 'Cache-Control': FOREVER })
      .send(regions.packedData(region));
  });

  app.get('/api/play/edits/:edits', (request, reply): RegionEdits => {
    const { edits } = parseInput(z.object({ edits: z.string() }), request.params);
    const { state, mapEdits } = accessOf(request).game;
    if (state.map.edits !== edits) throw outdated();
    reply.header('Cache-Control', FOREVER);
    return mapEdits;
  });

  app.post(
    '/api/play/photos',
    {
      bodyLimit: MAX_PHOTO_BYTES,
      // Ohne Zugang soll niemand erst eine große Datei schicken können.
      onRequest: async (request) => void accessOf(request),
    },
    async (request): Promise<{ error: string | null }> => {
      const wanted = parseInput(photoRequestSchema, request.query);
      if (!Buffer.isBuffer(request.body)) throw new HttpError(400, 'Das Foto fehlt.');
      const photo = await cleanPhoto(request.body);
      const { game, player } = accessOf(request);
      return { error: game.actWithPhoto(player, wanted, photo) };
    },
  );

  // Wohin Push-Nachrichten für dieses Gerät gehen. Die App meldet das bei jedem Start.
  app.post('/api/play/push', (request) => {
    const target = parseInput(pushTargetSchema, request.body);
    const { game, player } = accessOf(request);
    const contact = `https://${request.host}`;
    if (!URL.canParse(contact)) throw new HttpError(400, 'Die Adresse der App ist ungültig.');
    hub.notifier.subscribe(game.id, player, { ...target, contact });
    return { ok: true };
  });

  const deviceSchema = pushTargetSchema.pick({ endpoint: true });

  app.delete('/api/play/push', (request) => {
    const { endpoint } = parseInput(deviceSchema, request.body);
    const { game, player } = accessOf(request);
    hub.notifier.unsubscribe(game.id, player, endpoint);
    return { ok: true };
  });

  app.post('/api/play/push/test', async (request): Promise<{ error: string | null }> => {
    const { endpoint } = parseInput(deviceSchema, request.body);
    const { game, player } = accessOf(request);
    return { error: await hub.notifier.test(game.id, player, endpoint) };
  });

  app.get('/api/play/photos/:photo', (request, reply) => {
    const { photo } = parseInput(z.object({ photo: z.string() }), request.params);
    const { game, player } = accessOf(request);
    const data = game.photo(player, photo);
    if (!data) throw new HttpError(404, 'Dieses Foto gibt es nicht mehr.');
    return reply
      .type('image/jpeg')
      .header('Cache-Control', 'private, max-age=86400, immutable')
      .send(data);
  });
}

function outdated(): HttpError {
  return new HttpError(404, 'Dieses Spiel nutzt inzwischen andere Gebietsdaten.');
}
