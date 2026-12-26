import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { MultiPolygonCoords } from '@app/spiel';
import { CENTRE, PFORZHEIM, rectangle } from './job.ts';
import { answerFromRecording } from './overpass-recording.ts';

/** Nachgebaute fremde Dienste auf diesem Rechner. Die Tests brauchen damit kein Internet. */

export interface FakeService {
  url: string;
  requests: { url: URL; userAgent: string | undefined; body: string }[];
  /** Austauschbar, um Störungen nachzustellen */
  answer: (url: URL, body: string, raw: Buffer) => Response | Promise<Response>;
  close: () => Promise<void>;
}

export async function serve(answer: FakeService['answer']): Promise<FakeService> {
  const server: Server = createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://localhost');
    const raw = await readBody(request);
    const body = raw.toString('utf8');
    service.requests.push({ url, userAgent: request.headers['user-agent'], body });
    const result = await service.answer(url, body, raw);
    response.writeHead(result.status, {
      ...Object.fromEntries(result.headers),
      'Access-Control-Allow-Origin': '*',
    });
    response.end(Buffer.from(await result.arrayBuffer()));
  });
  const service: FakeService = {
    url: '',
    requests: [],
    answer,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  service.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return service;
}

async function readBody(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

export const fakeOverpass = () => serve((_url, body) => answerFromRecording(body));

/** Eine Hintergrundkarte aus einer einzigen Farbe */
export const BLANK_MAP = {
  version: 8,
  sources: {},
  layers: [{ id: 'land', type: 'background', paint: { 'background-color': '#e9efe9' } }],
};

export const fakeMap = () => serve(() => Response.json(BLANK_MAP));

/** Orte, die die nachgebaute Ortssuche kennt */
const KNOWN: {
  osm_type: string;
  osm_id: number;
  name: string;
  detail: string;
  country: string;
  outline: MultiPolygonCoords | null;
}[] = [
  {
    osm_type: 'relation',
    osm_id: 1001,
    name: 'Karlsruhe Mitte',
    detail: 'Karlsruhe, Baden-Württemberg, Deutschland',
    country: 'de',
    outline: CENTRE,
  },
  {
    osm_type: 'node',
    osm_id: 1002,
    name: 'Karlsruhe',
    detail: 'Punkt ohne Fläche, Deutschland',
    country: 'de',
    outline: null,
  },
  {
    osm_type: 'relation',
    osm_id: 1003,
    name: 'Pforzheim',
    detail: 'Baden-Württemberg, Deutschland',
    country: 'de',
    outline: PFORZHEIM,
  },
  {
    osm_type: 'relation',
    osm_id: 1004,
    name: 'Frankreich',
    detail: 'zu groß für ein Spiel',
    country: 'fr',
    outline: [[[[-4, 43], [7, 43], [7, 50], [-4, 50], [-4, 43]]]],
  },
  {
    osm_type: 'relation',
    osm_id: 1005,
    name: 'Colmar',
    detail: 'Elsass, Frankreich',
    country: 'fr',
    outline: rectangle(7.33, 48.06, 7.38, 48.09),
  },
];

export const fakeNominatim = () =>
  serve((url) => {
    if (url.pathname === '/search') {
      const query = url.searchParams.get('q')!.toLowerCase();
      if (query === 'kaputt') return new Response('<html>', { status: 200 });
      if (query === 'gesperrt') return new Response('', { status: 403 });
      return Response.json(
        KNOWN.filter((k) => k.name.toLowerCase().includes(query)).map((k) => ({
          osm_type: k.osm_type,
          osm_id: k.osm_id,
          lat: '49.0025',
          lon: '8.405',
          name: k.name,
          display_name: `${k.name}, ${k.detail}`,
          boundingbox: ['48.99', '49.015', '8.385', '8.425'],
          address: { country_code: k.country },
        })),
      );
    }
    const wanted = url.searchParams.get('osm_ids');
    const place = KNOWN.find((k) => `${k.osm_type[0].toUpperCase()}${k.osm_id}` === wanted);
    if (!place) return Response.json([]);
    return Response.json([
      {
        name: place.name,
        display_name: `${place.name}, ${place.detail}`,
        geojson: place.outline
          ? { type: 'Polygon', coordinates: place.outline[0] }
          : { type: 'Point', coordinates: [8.405, 49.0025] },
      },
    ]);
  });
