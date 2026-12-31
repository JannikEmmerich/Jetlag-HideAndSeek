import type { Server } from 'node:http';
import { WebSocketServer, type RawData, type WebSocket } from 'ws';
import {
  clientMessageSchema,
  describeIssues,
  PROTOCOL_VERSION,
  type ClientMessage,
  type ServerMessage,
} from '@app/spiel';
import type { Time } from '../time.ts';
import type { Connection, Game } from './game.ts';
import type { GameHub } from './hub.ts';

export const SOCKET_PATH = '/api/ws';

/** Die größte Nachricht schließt 5.000 Haltestellen auf einmal aus. */
const MAX_MESSAGE_BYTES = 128 * 1024;
/** So lange darf eine neue Verbindung ohne gültigen Schlüssel offen bleiben. */
const HELLO_MS = 10_000;
/** Das Handy meldet sich alle 15 Sekunden. Bleibt es so lange still, ist es weg. */
const SILENCE_MS = 45_000;
/** So viel darf auf ein Handy warten, das nichts abholt. Eine Nachricht ist viel kleiner. */
const MAX_WAITING_BYTES = 4 * 1024 * 1024;

export interface SocketOptions {
  server: Server;
  hub: GameHub;
  time: Time;
  onError: (error: unknown) => void;
}

/** Nimmt WebSocket-Verbindungen an. Das Ergebnis trennt alle wieder. */
export function acceptSockets({ server, hub, time, onError }: SocketOptions): () => void {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  server.on('upgrade', (request, socket, head) => {
    if (request.url?.split('?')[0] !== SOCKET_PATH) {
      socket.destroy();
      return;
    }
    sockets.handleUpgrade(request, socket, head, (ws) => serve(ws));
  });

  function serve(ws: WebSocket): void {
    let session: { game: Game; connection: Connection } | null = null;
    let cancelTimeout = time.after(HELLO_MS, () => ws.terminate());
    const send = (message: ServerMessage) => {
      if (ws.bufferedAmount > MAX_WAITING_BYTES) ws.terminate();
      else ws.send(JSON.stringify(message));
    };

    const handle = (message: ClientMessage) => {
      if (message.t === 'hello') {
        if (session) return;
        const outdated = message.version !== PROTOCOL_VERSION;
        const found = outdated ? null : hub.find(message.key);
        if (!found) {
          send({ t: 'bye', reason: outdated ? 'outdated' : 'unknown' });
          ws.close();
          return;
        }
        if (!found.game.admits(found.player, 1)) {
          ws.terminate();
          return;
        }
        const connection = { player: found.player, send, close: () => ws.close() };
        session = { game: found.game, connection };
        found.game.connect(connection);
        return;
      }
      if (!session) {
        ws.close();
        return;
      }
      const { game, connection } = session;
      switch (message.t) {
        case 'do':
          send({ t: 'result', id: message.id, error: game.act(connection.player, message) });
          break;
        case 'position':
          game.setPosition(connection.player, message.position);
          break;
        case 'ping':
          send({ t: 'pong', sent: message.sent, now: time.now() });
          break;
      }
    };

    ws.on('message', (data) => {
      // Nach dem Trennen kommt oft noch an, was schon unterwegs war.
      if (ws.readyState !== ws.OPEN) return;
      // Ein Handy, das hier zu viel geschickt hat, verbindet sich neu und schickt den Rest nach.
      if (session && !session.game.admits(session.connection.player, kilobytes(data))) {
        ws.terminate();
        return;
      }
      cancelTimeout();
      cancelTimeout = time.after(SILENCE_MS, () => ws.terminate());
      const { message, answer } = read(data);
      if (!message) {
        if (session && answer) send(answer);
        else ws.close();
        return;
      }
      try {
        handle(message);
      } catch (error) {
        onError(error);
        const text = 'Auf dem Server ist ein Fehler aufgetreten. Einzelheiten stehen im Protokoll.';
        if (message.t === 'do') send({ t: 'result', id: message.id, error: text });
      }
    });
    ws.on('close', () => {
      cancelTimeout();
      if (session) session.game.disconnect(session.connection);
    });
    ws.on('error', () => ws.terminate());
  }

  return () => {
    for (const ws of sockets.clients) ws.terminate();
    sockets.close();
  };
}

const kilobytes = (data: RawData) => Math.ceil((data as Buffer).length / 1024);

/** Prüft eine Nachricht. Zu einer Aktion mit falschen Angaben gehört eine Antwort. */
function read(data: RawData): { message?: ClientMessage; answer?: ServerMessage } {
  let json: unknown;
  try {
    json = JSON.parse(data.toString());
  } catch {
    return {};
  }
  const result = clientMessageSchema.safeParse(json);
  if (result.success) return { message: result.data };
  const { t, id } = (json ?? {}) as { t?: unknown; id?: unknown };
  if (t !== 'do' || typeof id !== 'string') return {};
  return { answer: { t: 'result', id, error: describeIssues(result.error, 1)[0] } };
}
