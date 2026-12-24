import type { MapVersion } from '@app/spiel';
import { ApiError } from '../lib/api.ts';
import type { Board } from './board.ts';

/** Zugang der Seite zum Spielbrett im Worker */

export type Method = {
  [K in keyof Board]: Board[K] extends (...args: never[]) => unknown ? K : never;
}[keyof Board];

export interface BoardCall {
  id: number;
  map: MapVersion;
  accessKey: string;
  method: Method;
  args: unknown[];
}

export interface BoardReply {
  id: number;
  result?: unknown;
  /** Woran es lag. null: ein Fehler im Programm */
  failure?: { status: number; message: string } | null;
}

interface Pending {
  resolve: (result: never) => void;
  reject: (error: Error) => void;
}

let worker: Worker | null = null;
let calls = 0;
const pending = new Map<number, Pending>();

function start(): Worker {
  const created = new Worker(new URL('./board-worker.ts', import.meta.url), { type: 'module' });
  created.onmessage = ({ data }: MessageEvent<BoardReply>) => {
    const { id, result, failure } = data;
    const call = pending.get(id);
    pending.delete(id);
    if (failure) call?.reject(new ApiError(failure.status, failure.message));
    else if (failure === null) call?.reject(new Error('Fehler im Worker'));
    else call?.resolve(result as never);
  };
  // Nach einem Update fehlt die Datei des Workers. Der nächste Aufruf versucht es noch einmal.
  created.onerror = () => {
    created.terminate();
    worker = null;
    for (const { reject } of pending.values()) {
      reject(new ApiError(0, 'Ein Teil der App ließ sich nicht laden. Lade die Seite neu.'));
    }
    pending.clear();
  };
  return created;
}

export class RemoteBoard {
  private readonly map: MapVersion;
  private readonly accessKey: string;

  constructor(map: MapVersion, accessKey: string) {
    this.map = map;
    this.accessKey = accessKey;
  }

  /** Ruft eine Methode des Spielbretts auf. Beim ersten Mal lädt es das Gebiet. */
  ask<M extends Method>(
    method: M,
    ...args: Parameters<Board[M]>
  ): Promise<ReturnType<Board[M]>> {
    worker ??= start();
    const { map, accessKey } = this;
    const call: BoardCall = { id: ++calls, map, accessKey, method, args };
    return new Promise((resolve, reject) => {
      pending.set(call.id, { resolve, reject });
      worker!.postMessage(call);
    });
  }
}
