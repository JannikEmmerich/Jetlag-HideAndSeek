import sharp from 'sharp';
import { HttpError } from './http-error.ts';

/** So lang ist die längere Seite höchstens, in Pixeln. Zum Hineinzoomen am Handy reicht das. */
const MAX_SIDE = 1600;

// Alle anderen Formate, die sharp öffnen könnte, braucht hier niemand.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({
  operation: [
    'VipsForeignLoadJpegBuffer',
    'VipsForeignLoadPngBuffer',
    'VipsForeignLoadWebpBuffer',
  ],
});
// Fotos kommen selten. Dafür soll ein kleiner Server keinen Speicher frei halten.
sharp.cache(false);

/**
 * Speichert ein Foto neu, und zwar nur seine Bildpunkte. Handys schreiben Standort, Uhrzeit
 * und ein Vorschaubild dazu, und davon darf nichts bei den Suchenden ankommen.
 */
export async function cleanPhoto(file: Buffer): Promise<Buffer> {
  try {
    return await sharp(file)
      .autoOrient()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'Dieses Foto lässt sich nicht öffnen. Nimm ein anderes.');
  }
}
