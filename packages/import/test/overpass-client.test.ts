import { once } from 'node:events';
import { Worker } from 'node:worker_threads';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { ImportError, OverpassClient, type OverpassOptions, type Piece } from '../src/index.ts';

/** Ein nachgebauter Server: `answer` bekommt den Text der Abfrage und die wievielte sie ist. */
function clientFor(
  answer: (query: string, n: number) => Response | Promise<Response>,
  options: Partial<OverpassOptions> = {},
) {
  const requests: { query: string; init: RequestInit }[] = [];
  const waits: number[] = [];
  const progress: { share: number; note?: string }[] = [];
  const client = new OverpassClient({
    endpoint: 'https://overpass.example/api/interpreter',
    userAgent: 'test-agent/1.0',
    onProgress: (share, note) => progress.push({ share, note }),
    sleep: async (ms) => {
      waits.push(ms / 1000);
    },
    fetch: async (_url, init) => {
      const query = new URLSearchParams(String(init!.body)).get('data')!.split('\n')[1];
      requests.push({ query, init: init! });
      return answer(query, requests.length);
    },
    ...options,
  });
  const loaded: number[] = [];
  const load = (pieces: Piece[], range?: [number, number]) =>
    client.load(pieces, (elements) => loaded.push(...elements.map((e) => e.id)), range);
  const queries = () => requests.map((r) => r.query);
  return { client, load, loaded, requests, queries, waits, progress };
}

/** Steht für die Zahlen von `from` bis `to`. Teilen halbiert den Bereich. */
function range(from: number, to: number, cheapToSplit = false): Piece {
  const middle = Math.floor((from + to) / 2);
  return {
    query: `${from}-${to}`,
    split: () =>
      from === to ? [] : [range(from, middle, cheapToSplit), range(middle + 1, to, cheapToSplit)],
    cheapToSplit,
  };
}

const boundsOf = (query: string) => query.split('-').map(Number);
const sizeOf = (query: string) => boundsOf(query)[1] - boundsOf(query)[0] + 1;

/** Die richtige Antwort */
function numbers(query: string): Response {
  return Response.json({
    osm3s: { timestamp_osm_base: '2026-12-01T00:00:00Z' },
    elements: Array.from({ length: sizeOf(query) }, (_, i) => ({
      type: 'node',
      id: boundsOf(query)[0] + i,
    })),
  });
}

const status = (code: number, text = '') => new Response(text, { status: code });
const remark = (text: string) =>
  Response.json({ elements: [{ type: 'node', id: 99 }], remark: text });

/** Lässt so viele Sekunden vergehen, bis die Antwort kommt. */
function after<T>(seconds: number, answer: () => T): T {
  if (!vi.isFakeTimers()) vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(Date.now() + seconds * 1000);
  return answer();
}
afterEach(() => vi.useRealTimers());

test('meldet sich mit eigenem User-Agent und merkt sich den Datenstand', async () => {
  const { client, load, loaded, requests } = clientFor(numbers);
  expect(client.dataTime).toBeNull();
  await load([range(1, 3)]);
  expect(loaded).toEqual([1, 2, 3]);
  expect(new Headers(requests[0].init.headers).get('user-agent')).toBe('test-agent/1.0');
  expect(requests[0].init.method).toBe('POST');
  expect(client.name).toBe('overpass.example');
  expect(client.dataTime).toBe('2026-12-01T00:00:00Z');
});

test('rechnet der Server so lange wie erlaubt, reicht die Zeit noch für Cloudflare', async () => {
  const { load, requests } = clientFor(numbers);
  await load([range(1, 1)]);
  const data = new URLSearchParams(String(requests[0].init.body)).get('data')!;
  const seconds = Number(/\[timeout:(\d+)\]/.exec(data)![1]);
  // Bis zu 15 Sekunden wartet Overpass vorher auf einen freien Platz.
  expect(seconds + 15).toBeLessThan(125);
});

test('schließt der Server die Verbindung, während der Import rechnet, geht es danach normal weiter', async () => {
  /** So viele Verbindungen hat der Server schon geschlossen. */
  const closed = new Int32Array(new SharedArrayBuffer(4));
  const server = new Worker(
    `const { parentPort, workerData: closed } = require('node:worker_threads');
    const server = require('node:http').createServer((request, response) => {
      request.resume().on('end', () => response.end('{"elements":[]}'));
    });
    server.keepAliveTimeout = 0;
    server.on('connection', (socket) => socket.on('close', () => {
      Atomics.add(closed, 0, 1);
      Atomics.notify(closed, 0);
    }));
    parentPort.on('message', () => server.closeAllConnections());
    server.listen(0, '127.0.0.1', () => parentPort.postMessage(server.address().port));`,
    { eval: true, workerData: closed },
  );
  const [port] = await once(server, 'message');
  const { load, waits } = clientFor(numbers, {
    endpoint: `http://127.0.0.1:${port}/`,
    fetch: undefined,
  });
  for (let i = 0; i < 5; i++) {
    // Nur eine Verbindung, die schon mehrere Abfragen getragen hat, macht Ärger.
    await load([range(1, 1), range(2, 2)]);
    server.postMessage('schließen');
    // Wie beim Rechnen: Node kommt solange zu nichts anderem.
    Atomics.wait(closed, 0, i, 5_000);
  }
  await server.terminate();
  expect(waits).toEqual([]);
});

describe('der Server ist überlastet', () => {
  test.each([429, 502, 503, 504, 520, 521, 522, 523, 530])(
    'HTTP %i: wartet und versucht es noch einmal',
    async (code) => {
      const { load, loaded, queries, waits } = clientFor((q, n) =>
        n < 3 ? status(code) : numbers(q),
      );
      await load([range(1, 4)]);
      expect(queries()).toEqual(['1-4', '1-4', '1-4']);
      expect(waits).toEqual([30, 60]);
      expect(loaded).toEqual([1, 2, 3, 4]);
    },
  );

  test('gibt nach drei Wartezeiten auf und nennt Auswege', async () => {
    const { load, requests, waits } = clientFor(() => status(429));
    await expect(load([range(1, 4)])).rejects.toThrow(
      /overpass\.example ist überlastet\. .*Import-Skript auf deinem Rechner/,
    );
    expect(waits).toEqual([30, 60, 120]);
    expect(requests).toHaveLength(4);
  });

  test('ohne Verbindung genauso', async () => {
    const { load, waits } = clientFor(() => Promise.reject(new TypeError('fetch failed')));
    await expect(load([range(1, 4)])).rejects.toThrow(/antwortet nicht/);
    expect(waits).toHaveLength(3);
  });

  test('die Geduld gilt für jedes Stück neu', async () => {
    const { load, waits } = clientFor((q, n) => (n % 3 === 0 ? numbers(q) : status(429)));
    await load([range(1, 2), range(3, 4), range(5, 6)]);
    expect(waits).toEqual([30, 60, 30, 60, 30, 60]);
  });

  test('kam dieselbe Abfrage gerade erst, antwortet Overpass mit HTTP 200 und einer HTML-Seite', async () => {
    const page =
      '<html><p><strong>Error</strong>: runtime error: open64: 0 Success /osm3s_osm_base Dispatcher_Client::request_read_and_idx::duplicate_query </p></html>';
    const { load, loaded, waits } = clientFor((q, n) => (n === 1 ? status(200, page) : numbers(q)));
    await load([range(1, 2)]);
    expect(waits).toEqual([30]);
    expect(loaded).toEqual([1, 2]);
  });

  test('Abbrechen wirkt auch während der Wartezeit', async () => {
    const abort = new AbortController();
    const { load, requests } = clientFor(() => status(429), {
      signal: abort.signal,
      sleep: undefined,
      onProgress: (_share, note) => {
        if (note) setTimeout(() => abort.abort(new ImportError('Abgebrochen.')), 10);
      },
    });
    await expect(load([range(1, 4)])).rejects.toThrow('Abgebrochen.');
    expect(requests).toHaveLength(1);
  });
});

describe('eine Abfrage ist zu groß', () => {
  test.each([
    ['HTTP 524 von Cloudflare', () => status(524)],
    [
      'Zeit abgelaufen',
      () => remark('runtime error: Query timed out in "query" at line 3 after 91 seconds.'),
    ],
    ['Speicher voll', () => remark('runtime error: Query ran out of memory in "query" at line 2.')],
    ['HTTP 504 erst nach einer Minute', () => after(60, () => status(504))],
    ['HTTP 500 erst nach einer Minute', () => after(60, () => status(500))],
    [
      'Verbindung nach einer Minute weg',
      () => after(60, () => Promise.reject(new TypeError('terminated'))),
    ],
  ])('%s: macht mit kleineren Stücken weiter', async (_name, tooBig) => {
    const { load, loaded, queries, waits } = clientFor((q) =>
      sizeOf(q) > 2 ? tooBig() : numbers(q),
    );
    await load([range(1, 4)]);
    expect(queries()).toEqual(['1-4', '1-2', '3-4']);
    expect(loaded).toEqual([1, 2, 3, 4]);
    expect(waits).toEqual([]);
  });

  test('teilt so lange, bis es klappt, und behält, was schon geladen ist', async () => {
    const { load, loaded, queries } = clientFor((q) => (sizeOf(q) > 2 ? status(524) : numbers(q)));
    await load([range(1, 2), range(3, 10)]);
    expect(queries()).toEqual(['1-2', '3-10', '3-6', '3-4', '5-6', '7-10', '7-8', '9-10']);
    expect(loaded).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  test('macht Teilen keine Mehrarbeit, teilt er die übrigen gleich mit, auch im nächsten Schritt', async () => {
    const { load, loaded, queries } = clientFor((q) => (sizeOf(q) > 2 ? status(524) : numbers(q)));
    await load([range(1, 4, true), range(5, 8, true), range(9, 12)]);
    expect(queries()).toEqual(['1-4', '1-2', '3-4', '5-6', '7-8', '9-12', '9-10', '11-12']);
    await load([range(13, 16, true), range(17, 17, true), range(18, 19)]);
    expect(queries().slice(8)).toEqual(['13-14', '15-16', '17-17', '18-19']);
    expect(loaded).toEqual(Array.from({ length: 19 }, (_, i) => i + 1));
  });

  test('geht es nicht kleiner, sagt er das', async () => {
    const { load, queries } = clientFor(() => status(524));
    await expect(load([range(1, 4)])).rejects.toThrow(
      /overpass\.example ist selbst für kleine Abfragen zu langsam\. .*OSM-Auszug/,
    );
    expect(queries()).toEqual(['1-4', '1-2', '1-1']);
  });

  test('der Fortschritt läuft trotzdem nie rückwärts', async () => {
    const { load, progress } = clientFor((q, n) => {
      if (n === 3) return status(429);
      return sizeOf(q) > 2 ? status(524) : numbers(q);
    });
    await load([range(1, 8), range(9, 10)], [0.5, 1]);
    const shares = progress.map((p) => p.share);
    expect(shares[0]).toBe(0.5);
    expect(shares.at(-1)).toBe(1);
    expect(shares).toEqual([...shares].sort((a, b) => a - b));
    expect(progress.flatMap((p) => p.note ?? [])).toEqual([
      'overpass.example braucht zu lange, weiter mit kleineren Abfragen',
      'overpass.example braucht zu lange, weiter mit kleineren Abfragen',
      'overpass.example ist überlastet, neuer Versuch in 30 s',
      '2. Versuch',
      'overpass.example braucht zu lange, weiter mit kleineren Abfragen',
    ]);
  });
});

describe('der Server lehnt ab', () => {
  test.each([400, 401, 403, 500])('HTTP %i wird nicht wiederholt', async (code) => {
    const { load, requests } = clientFor(() => status(code));
    await expect(load([range(1, 4)])).rejects.toThrow(`hat die Abfrage abgelehnt (HTTP ${code})`);
    expect(requests).toHaveLength(1);
  });

  test.each([
    ['eine HTML-Seite', () => status(200, '<html>Wartung</html>')],
    ['fremdes JSON', () => Response.json({ hello: 'world' })],
    ['leeres JSON', () => Response.json(null)],
  ])('%s statt Daten', async (_name, answer) => {
    const { load } = clientFor(answer);
    await expect(load([range(1, 4)])).rejects.toThrow(/keine lesbaren Daten/);
  });

  test('ein Fehler in der Datenbank steht so in der Meldung', async () => {
    const text = 'runtime error: open64: 2 No such file or directory /db/nodes.bin';
    const { load, requests } = clientFor(() => remark(text));
    await expect(load([range(1, 4)])).rejects.toThrow(
      `overpass.example meldet einen Fehler: ${text}`,
    );
    expect(requests).toHaveLength(1);
  });
});

describe('ein Server ohne Flächendaten', () => {
  const page =
    '<html><p><strong>Error</strong>: runtime error: The dispatcher (i.e. the database management system) is turned off. </p></html>';
  const answers: [string, () => Response][] = [
    ['ohne den Dienst dafür', () => status(504, page)],
    [
      'frisch aufgesetzt',
      () =>
        remark(
          'runtime error: open64: 2 No such file or directory /db/db/area_blocks.bin File_Blocks::File_Blocks::1',
        ),
    ],
  ];

  test.each(answers)('%s: Der Import kommt ohne sie aus', async (_name, answer) => {
    const { load, loaded, waits } = clientFor((q) => (q === '1-1' ? answer() : numbers(q)));
    await load([{ ...range(1, 1), needsAreas: true }, range(2, 3)]);
    expect(loaded).toEqual([2, 3]);
    expect(waits).toEqual([]);
  });

  test('schreibt Cloudflare die Fehlerseite um, versucht er es einmal neu und geht dann weiter', async () => {
    const { load, loaded, queries, waits } = clientFor((q) =>
      q === '1-1' ? status(504) : numbers(q),
    );
    await load([{ ...range(1, 1), needsAreas: true }, range(2, 3)]);
    expect(queries()).toEqual(['1-1', '1-1', '2-3']);
    expect(waits).toEqual([30]);
    expect(loaded).toEqual([2, 3]);
  });

  test('braucht er für die Flächen zu lange, geht es ebenfalls ohne weiter', async () => {
    const { load, loaded, queries } = clientFor((q) => (q === '1-1' ? status(524) : numbers(q)));
    await load([{ ...range(1, 1), needsAreas: true }, range(2, 3, true)]);
    expect(queries()).toEqual(['1-1', '2-3']);
    expect(loaded).toEqual([2, 3]);
  });

  test('bei allen anderen Abfragen heißt dieselbe Seite: Der Server startet gerade neu', async () => {
    const { load, waits } = clientFor((q, n) => (n === 1 ? status(504, page) : numbers(q)));
    await load([range(1, 1)]);
    expect(waits).toEqual([30]);
  });
});
