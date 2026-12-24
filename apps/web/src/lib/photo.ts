/** Fotos fürs Verschicken vorbereiten */

/** So groß liefert sie auch der Server aus. Mehr zu schicken kostet nur Zeit. */
const MAX_SIDE = 1600;
const QUALITY = 0.82;

/** Verkleinert ein Foto auf dem Handy. Dabei fallen Ort und Kameradaten schon weg. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const image = await decode(file);
  const { width, height } = image;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', QUALITY);
}

/** Der Weg über <img> dreht Hochformate in jedem Browser richtig. */
async function decode(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function dataUrlToBlob(url: string): Blob {
  const [head, data] = url.split(',');
  const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0));
  return new Blob([bytes], { type: /^data:([^;]+)/.exec(head)?.[1] });
}
