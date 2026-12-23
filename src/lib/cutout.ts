"use client";

export interface Cutout {
  /** Garment front, cropped to its own outline and filled past the edges. */
  printUrl: string;
  /** Most common cloth colour. */
  color: string;
  /** Upright JPEG of the original, at most 1600 px. */
  photo: Blob;
  /** Share of the picture the garment covers. Very low or high means the cut-out probably failed. */
  cover: number;
}

const SIDE = 384;

/** Separates a garment from a plain backdrop by growing inward from the picture's border. */
export async function cutOut(file: Blob): Promise<Cutout> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const draw = (w: number, h: number) => {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    return { c, g };
  };
  const scale = Math.min(1, SIDE / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(8, Math.round(bitmap.width * scale)), h = Math.max(8, Math.round(bitmap.height * scale));
  const small = draw(w, h);
  small.g.drawImage(bitmap, 0, 0, w, h);
  const px = small.g.getImageData(0, 0, w, h).data;

  const outside = new Uint8Array(w * h);
  const stack: number[] = [];
  for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) stack.push(y * w, y * w + w - 1);
  stack.forEach((i) => (outside[i] = 1));
  const far = (a: number, b: number) => Math.abs(px[a * 4] - px[b * 4]) + Math.abs(px[a * 4 + 1] - px[b * 4 + 1]) + Math.abs(px[a * 4 + 2] - px[b * 4 + 2]);
  while (stack.length) {
    const i = stack.pop()!, x = i % w;
    // Backdrops shade gradually, so compare neighbours rather than one fixed colour.
    for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]) {
      if (j < 0 || j >= w * h || outside[j] || far(i, j) > 14) continue;
      outside[j] = 1;
      stack.push(j);
    }
  }

  let x0 = w, x1 = 0, y0 = h, y1 = 0, inside = 0;
  const bins = new Map<number, [number, number, number, number]>();
  for (let i = 0; i < w * h; i++) {
    if (outside[i]) continue;
    inside++;
    const x = i % w, y = (i / w) | 0;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    const [r, g, b] = [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]];
    const bin = bins.get(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += r; bin[2] += g; bin[3] += b;
    bins.set(((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4), bin);
  }
  const cover = inside / (w * h);
  if (cover < 0.02) { x0 = y0 = 0; x1 = w - 1; y1 = h - 1; }
  const top = [...bins.values()].sort((a, b) => b[0] - a[0])[0] ?? [1, 128, 128, 128];
  const color = `#${[1, 2, 3].map((k) => Math.round(top[k] / top[0]).toString(16).padStart(2, "0")).join("")}`;

  const mask = draw(w, h);
  const m = mask.g.createImageData(w, h);
  for (let i = 0; i < w * h; i++) m.data[i * 4 + 3] = outside[i] && cover >= 0.02 ? 0 : 255;
  mask.g.putImageData(m, 0, 0);
  const cut = draw(bitmap.width, bitmap.height);
  cut.g.drawImage(mask.c, 0, 0, bitmap.width, bitmap.height);
  cut.g.globalCompositeOperation = "source-in";
  cut.g.drawImage(bitmap, 0, 0);
  const out = draw(1024, 1024);
  out.g.fillStyle = color;
  out.g.fillRect(0, 0, 1024, 1024);
  out.g.drawImage(cut.c, x0 / scale, y0 / scale, (x1 - x0 + 1) / scale, (y1 - y0 + 1) / scale, 0, 0, 1024, 1024);

  const keep = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const full = draw(Math.round(bitmap.width * keep), Math.round(bitmap.height * keep));
  full.g.drawImage(bitmap, 0, 0, full.c.width, full.c.height);
  const photo = await new Promise<Blob>((ok, no) => full.c.toBlob((b) => (b ? ok(b) : no(new Error("This photo could not be read."))), "image/jpeg", 0.9));
  return { printUrl: out.c.toDataURL("image/jpeg", 0.9), color, photo, cover };
}
