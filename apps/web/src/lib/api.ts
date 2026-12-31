import {
  PHOTO_UPLOAD_MS,
  type AccessInfo,
  type AppInfo,
  type GameList,
  type ImportRequest,
  type ImportStart,
  type ImportState,
  type JoinInfo,
  type JoinRequest,
  type JoinResult,
  type NewGame,
  type Outline,
  type PhotoRequest,
  type PushTarget,
  type Region,
  type RegionEdits,
  type RegionSummary,
  type SearchHit,
  type SetupInfo,
} from '@app/spiel';
import { dataUrlToBlob } from './photo.ts';

/** Fehler mit einer Meldung, die so in der Oberfläche stehen kann. */
export class ApiError extends Error {
  override name = 'ApiError';
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const LOGGED_OUT = 'app:logged-out';

/** Meldet, wenn der Server die Anmeldung nicht mehr anerkennt. */
export function onLoggedOut(callback: () => void): () => void {
  window.addEventListener(LOGGED_OUT, callback);
  return () => window.removeEventListener(LOGGED_OUT, callback);
}

async function send(
  method: string,
  path: string,
  body?: unknown,
  key?: string,
  signal?: AbortSignal,
): Promise<Response> {
  const isFile = body instanceof Blob;
  const headers = new Headers();
  if (body !== undefined) {
    headers.set('Content-Type', isFile ? 'application/octet-stream' : 'application/json');
  }
  if (key) headers.set('Authorization', `Bearer ${key}`);
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body === undefined ? undefined : isFile ? body : JSON.stringify(body),
      signal,
    });
  } catch {
    throw new ApiError(0, 'Der Server ist nicht erreichbar.');
  }
  if (response.ok) return response;
  if (response.status === 401 && !key && path !== '/api/login') {
    window.dispatchEvent(new Event(LOGGED_OUT));
  }
  const message = await response.json().then(
    (data: { message?: string }) => data.message,
    () => undefined,
  );
  throw new ApiError(
    response.status,
    message ??
      (response.status >= 502
        ? 'Der Server antwortet gerade nicht.'
        : `Der Server meldet Fehler ${response.status}.`),
  );
}

async function json<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send(method, path, body)).json() as Promise<T>;
}

export const api = {
  info: () => json<AppInfo>('GET', '/api/info'),
  login: (password: string) => json('POST', '/api/login', { password }),
  logout: () => json('POST', '/api/logout'),

  setup: () => json<SetupInfo>('GET', '/api/setup'),
  search: (q: string) =>
    json<SearchHit[]>('GET', `/api/search?${new URLSearchParams({ q }).toString()}`),
  outline: (osm: string) => json<Outline>('GET', `/api/outline/${osm}`),

  importState: () => json<ImportState>('GET', '/api/import'),
  startImport: (start: ImportStart) => json<ImportState>('POST', '/api/import', start),
  clearImport: () => json<ImportState>('DELETE', '/api/import'),
  /** Die Auftragsdatei für das Skript auf dem eigenen Rechner */
  jobFile: (request: ImportRequest) => send('POST', '/api/job', request),

  regions: () => json<RegionSummary[]>('GET', '/api/regions'),
  region: (id: string) =>
    json<{ summary: RegionSummary; edits: RegionEdits }>('GET', `/api/regions/${id}`),
  regionData: (id: string) => json<Region>('GET', `/api/regions/${id}/data`),
  uploadRegion: (file: Blob) => json<RegionSummary>('POST', '/api/regions', file),
  saveEdits: (id: string, edits: RegionEdits) =>
    json<RegionSummary>('PUT', `/api/regions/${id}/edits`, edits),
  renameRegion: (id: string, name: string) =>
    json<RegionSummary>('PATCH', `/api/regions/${id}`, { name }),
  deleteRegion: (id: string) => json('DELETE', `/api/regions/${id}`),

  games: () => json<GameList>('GET', '/api/games'),
  createGame: (game: NewGame) => json<JoinResult & { code: string }>('POST', '/api/games', game),
  deleteGame: (id: string) => json('DELETE', `/api/games/${id}`),

  joinInfo: (code: string) => json<JoinInfo>('GET', `/api/join/${code}`),
  join: (request: JoinRequest) => json<JoinResult>('POST', '/api/join', request),
  access: async (key: string) =>
    (await send('GET', '/api/play/access', undefined, key)).json() as Promise<AccessInfo>,
  /** Gebietsdaten für Mitspielende. Die Adresse steht für genau einen Inhalt. */
  playData: (path: string, key: string) => send('GET', `/api/play/${path}`, undefined, key),
  /** Antwortet mit einem Foto. Zurück kommt null oder die Meldung, warum es nicht zählt. */
  sendPhoto: async (request: PhotoRequest, photo: string, key: string) => {
    const query = new URLSearchParams(Object.entries(request).map(([k, v]) => [k, String(v)]));
    const response = await send(
      'POST',
      `/api/play/photos?${query.toString()}`,
      dataUrlToBlob(photo),
      key,
      // Im Funkloch meldet der Browser sonst nie, dass ein Foto nicht ankommt.
      AbortSignal.timeout(PHOTO_UPLOAD_MS),
    );
    return ((await response.json()) as { error: string | null }).error;
  },
  photo: async (id: string, key: string) =>
    (await send('GET', `/api/play/photos/${id}`, undefined, key)).blob(),

  /** Ab jetzt gehen Push-Nachrichten auch an dieses Gerät. */
  startPush: (target: PushTarget, key: string) => send('POST', '/api/play/push', target, key),
  stopPush: (endpoint: string, key: string) => send('DELETE', '/api/play/push', { endpoint }, key),
  /** Schickt eine Probe. Zurück kommt null oder die Meldung, warum sie nicht rausging. */
  testPush: async (endpoint: string, key: string) => {
    const response = await send('POST', '/api/play/push/test', { endpoint }, key);
    return ((await response.json()) as { error: string | null }).error;
  },
};

export function messageOf(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  console.error(error);
  return 'Da ist etwas schiefgegangen. Lade die Seite neu und versuch es noch einmal.';
}

/** Speichert eine Antwort des Servers als Datei. */
export async function saveResponse(response: Response): Promise<string> {
  const name =
    /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '')?.[1] ?? 'datei';
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return name;
}
