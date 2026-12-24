import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {
  joinRequestSchema,
  newGameSchema,
  type JoinInfo,
  type JoinResult,
  type RegionEdits,
} from '@app/spiel';
import { FailureLimit } from '../failure-limit.ts';
import { HttpError, parseInput } from '../http-error.ts';
import type { RegionStore } from '../regions.ts';
import type { Time } from '../time.ts';
import type { GameHub } from './hub.ts';

/** So viele falsche Spielcodes sind je Adresse in zehn Minuten erlaubt. */
const MAX_WRONG_CODES = 20;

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

  const gameOf = (request: FastifyRequest) => {
    const key = /^Bearer ([\w-]+)$/.exec(request.headers.authorization ?? '')?.[1];
    const found = key ? hub.find(key) : null;
    if (!found) throw new HttpError(403, 'Du bist in diesem Spiel nicht mehr dabei.');
    return found.game;
  };

  // Beide Adressen enthalten die Kennung des Inhalts. Er ändert sich also nie, und das
  // Handy muss ihn nur einmal laden.
  const FOREVER = 'private, max-age=31536000, immutable';

  app.get('/api/play/region/:id', (request, reply) => {
    const { id } = parseInput(z.object({ id: z.string() }), request.params);
    if (gameOf(request).regionId !== id) throw outdated();
    return reply
      .type('application/json')
      .headers({ 'Content-Encoding': 'gzip', 'Cache-Control': FOREVER })
      .send(regions.packedData(id));
  });

  app.get('/api/play/edits/:id', (request, reply): RegionEdits => {
    const { id } = parseInput(z.object({ id: z.string() }), request.params);
    const { state, mapEdits } = gameOf(request);
    if (state.map.edits !== id) throw outdated();
    reply.header('Cache-Control', FOREVER);
    return mapEdits;
  });
}

function outdated(): HttpError {
  return new HttpError(404, 'Dieses Spiel nutzt inzwischen andere Gebietsdaten.');
}
