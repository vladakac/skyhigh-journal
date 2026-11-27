/**
 * Screenshotovi trejda se čuvaju u istoj listi (trades.screenshots):
 *  - "https://..."            -> link (TradingView ili direktna slika), ne troši prostor
 *  - "<user_id>/<trade>/x.webp" -> fajl u Supabase Storage-u
 */

export const STORAGE_LIMIT_BYTES = 1024 ** 3; // Supabase free plan: 1 GB

export const isLink = (entry: string) => /^https?:\/\//i.test(entry);

/** TradingView "Copy link" -> direktna slika; za ostale linkove vraća null ako nije slika */
export function linkToImageUrl(url: string): string | null {
  const tv = url.match(/tradingview\.com\/x\/([A-Za-z0-9]+)/i);
  if (tv) {
    const id = tv[1];
    return `https://s3.tradingview.com/snapshots/${id[0].toLowerCase()}/${id}.png`;
  }
  if (/s3\.tradingview\.com\/snapshots\//i.test(url)) return url;
  if (/\.(png|jpe?g|webp|gif)(\?.*)?$/i.test(url)) return url;
  return null;
}

/** Izvlači prvi URL iz nalepljenog teksta */
export function extractUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[).,]+$/, "") : null;
}

const MAX_SIDE = 1920;

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Smanjuje sliku (najduža strana max 1920 px) i pretvara je u WebP
 * (ili JPEG gde browser ne zna WebP, npr. stariji Safari).
 * Ako kompresija ne smanji fajl, vraća original.
 */
export async function compressImage(file: File): Promise<{ blob: Blob; ext: string }> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    let blob = await toBlob(canvas, "image/webp", 0.82);
    let ext = "webp";
    if (!blob || blob.type !== "image/webp") {
      blob = await toBlob(canvas, "image/jpeg", 0.85);
      ext = "jpg";
    }
    if (blob && blob.size < file.size) return { blob, ext };
  } catch {
    // ako browser ne može da obradi sliku, šalje se original
  }
  return { blob: file, ext: file.name.split(".").pop()?.toLowerCase() || "png" };
}

export function fmtBytes(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  if (bytes < 1024 ** 3) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 ** 3).toFixed(2)} GB`;
}
