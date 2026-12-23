import sharp from "sharp";

export interface Shape {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
}

/** Flat shapes on a flat ground, so the right answer is known in advance. */
export function draw(width: number, height: number, ground: string, shapes: Shape[]): Promise<Buffer> {
  const rects = shapes.map((s) => `<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" fill="${s.color}"/>`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${ground}"/>${rects.join("")}</svg>`;
  return sharp(Buffer.from(svg)).jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** A stand-in shopper: head, top and legs in front of a patterned wall. */
export function shopper(top: string, extra: Shape[] = [], face = "#c99b7a"): Promise<Buffer> {
  const wall: Shape[] = [];
  for (let y = 0; y < 900; y += 60) {
    for (let x = 0; x < 600; x += 60) if ((x + y) % 120 === 0) wall.push({ x, y, w: 60, h: 60, color: "#9fb0a4" });
  }
  return draw(600, 900, "#b7c4bb", [
    ...wall,
    { x: 250, y: 80, w: 100, h: 130, color: face },
    { x: 180, y: 230, w: 240, h: 280, color: top },
    { x: 200, y: 510, w: 200, h: 330, color: "#30343c" },
    ...extra,
  ]);
}

export function productPhoto(color: string, ground = "#ffffff"): Promise<Buffer> {
  return draw(500, 500, ground, [
    { x: 120, y: 100, w: 260, h: 320, color },
    { x: 60, y: 100, w: 380, h: 90, color },
  ]);
}
