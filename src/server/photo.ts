import sharp from "sharp";
import { ApiError } from "./http";

export const MAX_SIDE = 1600;
export const MAX_JPEG_BYTES = 4 * 1024 * 1024;
/** Phone photos are 5 to 12 MB. */
export const MAX_INPUT_BYTES = 15 * 1024 * 1024;

// Every picture is different, so a cache of decoded ones only holds memory.
sharp.cache(false);

let queue: Promise<unknown> = Promise.resolve();

/** One at a time: an opened phone photo takes tens of megabytes, and a small server has 512. */
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const mine = queue.then(work);
  queue = mine.catch(() => {});
  return mine;
}

export interface PreparedPhoto {
  jpeg: Buffer;
  width: number;
  height: number;
}

/**
 * Upright sRGB JPEG with no metadata. sharp drops EXIF, GPS and comments unless
 * asked to keep them. Everything stays in memory.
 */
export async function toCleanJpeg(input: Buffer): Promise<PreparedPhoto> {
  if (input.byteLength > MAX_INPUT_BYTES) {
    throw new ApiError(413, "IMAGE_TOO_LARGE", "That photo is over 15 MB. Please choose a smaller one.");
  }
  return inTurn(() => clean(input));
}

async function clean(input: Buffer): Promise<PreparedPhoto> {
  try {
    const upright = await sharp(input, { limitInputPixels: 60_000_000 })
      .autoOrient()
      .resize({ width: MAX_SIDE, height: MAX_SIDE, fit: "inside", withoutEnlargement: true })
      .flatten({ background: "#ffffff" })
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height, channels } = upright.info;
    for (const quality of [90, 80, 65, 50]) {
      const jpeg = await sharp(upright.data, { raw: { width, height, channels } }).jpeg({ quality }).toBuffer();
      if (jpeg.byteLength < MAX_JPEG_BYTES) return { jpeg, width, height };
    }
  } catch {
    throw new ApiError(422, "PHOTO_UNREADABLE", "We couldn't open that picture. Please use a JPEG, PNG or WebP photo.");
  }
  throw new ApiError(413, "IMAGE_TOO_LARGE", "We couldn't make that photo small enough. Please choose another.");
}

export interface PhotoIssue {
  code: "TOO_SMALL" | "TOO_DARK" | "TOO_BRIGHT" | "BLURRED" | "ODD_SHAPE" | "NOT_UPRIGHT";
  /** A blocking issue stops the try-on, because it would probably waste a credit. */
  blocking: boolean;
  message: string;
}

export interface PhotoCheck {
  ok: boolean;
  issues: PhotoIssue[];
  measured: { width: number; height: number; brightness: number; sharpness: number };
}

export async function checkPhoto(photo: PreparedPhoto): Promise<PhotoCheck> {
  const { width, height } = photo;
  const { data, info } = await sharp(photo.jpeg)
    .resize({ width: 512, height: 512, fit: "inside" })
    .greyscale()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const brightness = data.reduce((a, b) => a + b, 0) / data.length;
  const sharpness = sharpestTiles(data, info.width, info.height);

  const issues: PhotoIssue[] = [];
  const add = (code: PhotoIssue["code"], blocking: boolean, message: string) => issues.push({ code, blocking, message });

  if (Math.min(width, height) < 320 || Math.max(width, height) < 512) {
    add("TOO_SMALL", true, "This photo is too small. Use one at least 512 pixels tall.");
  }
  if (brightness < 35) add("TOO_DARK", true, "This photo is too dark. Face a window or turn on a light.");
  else if (brightness < 65) add("TOO_DARK", false, "This photo is a bit dark. More light gives a better picture.");
  else if (brightness > 245) add("TOO_BRIGHT", true, "This photo is washed out. Move out of direct light.");

  if (sharpness < 12) add("BLURRED", true, "This photo is blurred. Hold the phone still, or prop it up and use the timer.");
  else if (sharpness < 40) add("BLURRED", false, "This photo is slightly soft. A sharper one gives a better picture.");

  const ratio = width / height;
  if (ratio > 2.2 || ratio < 0.3) add("ODD_SHAPE", true, "This photo is too long and thin. Use a normal portrait photo.");
  else if (ratio > 1.1) add("NOT_UPRIGHT", false, "An upright, head-to-toe photo works best.");

  return {
    ok: !issues.some((i) => i.blocking),
    issues,
    measured: { width, height, brightness: Math.round(brightness), sharpness: Math.round(sharpness) },
  };
}

/**
 * Laplacian variance of the sharper tiles. The average over the whole frame
 * would call a sharp person against a plain wall blurred.
 */
function sharpestTiles(grey: Buffer, w: number, h: number): number {
  const tile = 32;
  const scores: number[] = [];
  for (let ty = 1; ty + tile < h; ty += tile) {
    for (let tx = 1; tx + tile < w; tx += tile) {
      let sum = 0;
      let sq = 0;
      for (let y = ty; y < ty + tile; y++) {
        for (let x = tx; x < tx + tile; x++) {
          const i = y * w + x;
          const v = 4 * grey[i] - grey[i - 1] - grey[i + 1] - grey[i - w] - grey[i + w];
          sum += v;
          sq += v * v;
        }
      }
      const n = tile * tile;
      scores.push(sq / n - (sum / n) ** 2);
    }
  }
  scores.sort((a, b) => b - a);
  return scores[Math.floor(scores.length * 0.1)] ?? 0;
}
