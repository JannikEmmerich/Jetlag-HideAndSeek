import sharp from 'sharp';
import { HttpError } from './http-error.ts';

/** So lang ist die längere Seite höchstens, in Pixeln. Zum Hineinzoomen am Handy reicht das. */
const MAX_SIDE = 1600;
/** Das Handy verkleinert vor dem Schicken auf MAX_SIDE. Geöffnet bräuchte mehr viel Speicher. */
const MAX_PIXELS = 2048 * 2048;
/** So oft darf ein JPEG sein Bild übermalen, um schärfer zu werden. Üblich ist zehn Mal. */
const MAX_PASSES = 100;

// Das Handy schickt immer JPEG. Die anderen Formate, die sharp öffnen könnte, braucht niemand.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpegBuffer'] });
// Fotos kommen selten. Dafür soll ein kleiner Server keinen Speicher frei halten.
sharp.cache(false);

/** Fotos kommen der Reihe nach dran, denn jedes braucht geöffnet viel Speicher. */
let queue: Promise<unknown> = Promise.resolve();

/**
 * Speichert ein Foto neu, und zwar nur seine Bildpunkte. Handys schreiben Standort, Uhrzeit
 * und ein Vorschaubild dazu, und davon darf nichts bei den Suchenden ankommen.
 */
export function cleanPhoto(file: Buffer): Promise<Buffer> {
  const photo = queue.then(() => redraw(file));
  queue = photo.catch(() => {});
  return photo;
}

async function redraw(file: Buffer): Promise<Buffer> {
  try {
    if (passesOf(file) > MAX_PASSES) throw new Error('Das Bild übermalt sich zu oft.');
    return await sharp(file, { limitInputPixels: MAX_PIXELS })
      .autoOrient()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 80 })
      .toBuffer();
  } catch {
    throw new HttpError(400, 'Dieses Foto lässt sich nicht öffnen. Nimm ein anderes.');
  }
}

/** Wie oft ein JPEG sein Bild malt. Diese beiden Bytes stehen nur am Anfang eines Durchgangs. */
function passesOf(file: Buffer): number {
  let passes = 0;
  for (let at = file.indexOf('ffda', 0, 'hex'); at !== -1; at = file.indexOf('ffda', at + 2, 'hex')) {
    passes++;
  }
  return passes;
}
