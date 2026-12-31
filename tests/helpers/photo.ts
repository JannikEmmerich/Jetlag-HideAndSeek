import sharp from 'sharp';
import type { LonLat } from '@app/spiel';

/** Ein Foto, wie eine Handykamera es speichert: quer, mit Drehung, Standort und Gerät */
export async function cameraPhoto([lon, lat]: LonLat, device = 'Knipse 3000'): Promise<Buffer> {
  const width = 2400;
  const height = 1200;
  // Links rot, rechts blau. Hochkant gedreht ist Rot oben.
  const pixels = Buffer.alloc(width * height * 3);
  for (let i = 0; i < width * height; i++) pixels[i * 3 + (i % width < width / 2 ? 0 : 2)] = 200;
  return sharp(pixels, { raw: { width, height, channels: 3 } })
    .withExif({
      IFD0: { Make: device },
      IFD3: {
        GPSLatitudeRef: 'N',
        GPSLatitude: `${Math.round(lat * 1e6)}/1000000 0/1 0/1`,
        GPSLongitudeRef: 'E',
        GPSLongitude: `${Math.round(lon * 1e6)}/1000000 0/1 0/1`,
      },
    })
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
}

/**
 * Ein kleines JPEG, das sein Bild so oft zusätzlich übermalt. Das ist erlaubt, kostet beim
 * Öffnen aber jedes Mal Zeit.
 */
export async function paintedOver(times: number): Promise<Buffer> {
  const file = await sharp({ create: { width: 64, height: 64, channels: 3, background: 'red' } })
    .jpeg({ progressive: true })
    .toBuffer();
  // Ein Durchgang für die Farbe Cr. Sind alle Bits da (letztes Byte 0), darf er sich wiederholen.
  const start = file.indexOf(Buffer.from('ffda0008010301013f01', 'hex'));
  const pass = Buffer.from(file.subarray(start, file.indexOf(0xff, start + 2)));
  pass[9] = 0;
  const end = file.length - 2;
  return Buffer.concat([file.subarray(0, end), ...Array<Buffer>(times).fill(pass), file.subarray(end)]);
}
