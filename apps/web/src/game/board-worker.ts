import type { MapVersion } from '@app/spiel';
import { ApiError } from '../lib/api.ts';
import { Board } from './board.ts';
import { loadRegion } from './region-data.ts';
import type { BoardCall, BoardReply } from './remote-board.ts';

/** Lädt das Gebiet und rechnet neben der Seite, damit die Karte dabei nicht stockt. */

let current: { map: string; board: Promise<Board> } | null = null;

function boardOf(version: MapVersion, accessKey: string): Promise<Board> {
  const map = `${version.region}/${version.edits}`;
  if (current?.map === map) return current.board;
  const board = loadRegion(version, accessKey).then(({ region, edits }) => new Board(region, edits));
  current = { map, board };
  // Ein Fehlversuch darf den nächsten nicht verhindern.
  board.catch(() => {
    if (current?.board === board) current = null;
  });
  return board;
}

self.addEventListener('message', async ({ data }: MessageEvent<BoardCall>) => {
  const { id, map, accessKey, method, args } = data;
  let reply: BoardReply;
  try {
    const board = await boardOf(map, accessKey);
    reply = { id, result: (board[method] as (...args: unknown[]) => unknown).apply(board, args) };
  } catch (error) {
    if (!(error instanceof ApiError)) console.error(error);
    reply = {
      id,
      failure: error instanceof ApiError ? { status: error.status, message: error.message } : null,
    };
  }
  self.postMessage(reply);
});
