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
