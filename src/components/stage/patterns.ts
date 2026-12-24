import { CanvasTexture, SRGBColorSpace, TextureLoader, type Texture } from "three";
import type { GarmentKind } from "@/contracts";

const W = 1024;

function shade(hex: string, by: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(Math.min(255, Math.max(0, by > 0 ? v + (255 - v) * by : v * (1 + by)))));
  return `rgb(${c.join(",")})`;
}

const luma = (hex: string) => { const n = parseInt(hex.slice(1), 16); return (0.3 * (n >> 16) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255)) / 255; };

/**
 * Draws construction details (seams, pockets, placket) on the garment's front view.
 * Template UVs are a front projection, so this canvas reads like a flat technical sketch.
 */
export function garmentTexture(kind: GarmentKind, color: string, fabricId: string, side: "front" | "back"): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = W;
  const g = canvas.getContext("2d")!;
  const denim = fabricId.endsWith("denim");
  const line = shade(color, luma(color) > 0.5 ? -0.28 : 0.22);
  const stitch = denim && luma(color) > 0.16 ? "#c98f3f" : line;
  g.fillStyle = color;
  g.fillRect(0, 0, W, W);

  if (denim) {
    // Fading down the thighs is what makes denim read as denim.
    for (const x of [0.34, 0.66]) {
      const f = g.createRadialGradient(x * W, 0.36 * W, 10, x * W, 0.36 * W, 0.2 * W);
      f.addColorStop(0, shade(color, 0.2));
      f.addColorStop(1, "transparent");
      g.globalAlpha = 0.55;
      g.fillStyle = f;
      g.fillRect(0, 0, W, W);
      g.globalAlpha = 1;
    }
  }
  const path = (points: [number, number][], width = 2.5, colour = line, dash: number[] = []) => {
    g.strokeStyle = colour;
    g.lineWidth = width;
    g.setLineDash(dash);
    g.beginPath();
    points.forEach(([x, y], i) => (i ? g.lineTo(x * W, y * W) : g.moveTo(x * W, y * W)));
    g.stroke();
    g.setLineDash([]);
  };
  const front = side === "front";

  if (kind === "trousers") {
    path([[0, 0.035], [1, 0.035]], 3);
    if (front) {
      path([[0.5, 0.0], [0.5, 0.24]], 3);
      if (denim) {
        path([[0.53, 0.04], [0.53, 0.16], [0.5, 0.2]], 2.5, stitch, [7, 4]);
        for (const s of [-1, 1]) path([[0.5 + s * 0.12, 0.04], [0.5 + s * 0.16, 0.1], [0.5 + s * 0.25, 0.115]], 2.5, stitch, [7, 4]);
        g.fillStyle = "#b7925a";
        g.beginPath(); g.arc(0.5 * W, 0.018 * W, 9, 0, 7); g.fill();
      } else {
        for (const s of [-1, 1]) {
          path([[0.5 + s * 0.13, 0.04], [0.5 + s * 0.22, 0.17]], 3);
          path([[0.5 + s * 0.13, 0.05], [0.5 + s * 0.2, 0.5], [0.5 + s * 0.3, 1]], 2);
        }
      }
    } else {
      path([[0.5, 0.0], [0.5, 0.25]], 3);
      for (const s of [-1, 1]) {
        const x = 0.5 + s * 0.13;
        if (denim) path([[x - 0.065, 0.09], [x + 0.065, 0.09], [x + 0.06, 0.2], [x, 0.225], [x - 0.06, 0.2], [x - 0.065, 0.09]], 2.5, stitch, [7, 4]);
        else path([[x - 0.055, 0.1], [x + 0.055, 0.1]], 4);
      }
    }
    path([[0, 0.985], [1, 0.985]], 2.5, stitch);
  }
  if (kind === "shirt" && front) {
    path([[0.488, 0], [0.488, 1]], 2);
    path([[0.512, 0], [0.512, 1]], 2);
    g.fillStyle = shade(color, 0.6);
    g.strokeStyle = line;
    for (let y = 0.1; y < 0.98; y += 0.13) { g.beginPath(); g.arc(0.5 * W, y * W, 6, 0, 7); g.fill(); g.stroke(); }
    // Close to the buttons: further out the chest turns sideways and a front view smears the line.
    path([[0.535, 0.32], [0.605, 0.32], [0.605, 0.43], [0.57, 0.45], [0.535, 0.43], [0.535, 0.32]], 2);
  }
  if (kind === "shirt" && !front) path([[0.3, 0.17], [0.7, 0.17]], 2);
  if (kind === "tee") path([[0, 0.965], [1, 0.965]], 2);
  if (kind === "dress") {
    path([[0.1, 0.385], [0.9, 0.385]], 2);
    if (front) for (const s of [-1, 1]) path([[0.5 + s * 0.12, 0.17], [0.5 + s * 0.1, 0.385]], 1.5);
    else path([[0.5, 0], [0.5, 0.62]], 2);
  }
  const t = new CanvasTexture(canvas);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A shopper's own garment photo as the front of the cloth. */
export function printTexture(url: string): Texture {
  const t = new TextureLoader().load(url);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Tiny tiling height map so cloth catches light like thread and not like plastic. */
export function weaveTexture(fabricId: string): CanvasTexture {
  const n = 64;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = n;
  const g = canvas.getContext("2d")!;
  const img = g.createImageData(n, n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let h: number;
      if (fabricId.endsWith("denim") || fabricId === "wool-suiting") h = (x + y) % 8 < 5 ? 190 : 90;
      else if (fabricId.includes("jersey") || fabricId.includes("rib")) h = 128 + 80 * Math.sin((x / 8) * Math.PI * 2) * Math.cos((y / 8) * Math.PI * 2 + Math.abs((x % 8) - 4));
      else h = ((x >> 2) + (y >> 2)) % 2 ? 175 : 105;
      const i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = h;
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  return new CanvasTexture(canvas);
}

/**
 * Uneven yarn, seen from a normal viewing distance. Linen has thick and thin threads both ways,
 * denim has faint streaks down the leg, wool is lightly mottled, and satin is perfectly even.
 */
export function yarnTexture(fabricId: string): CanvasTexture {
  const n = 512, canvas = document.createElement("canvas");
  canvas.width = canvas.height = n;
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#808080";
  g.fillRect(0, 0, n, n);
  // A small fixed sequence keeps every visit looking the same.
  let seed = 11;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const threads = (count: number, strength: number, down: boolean, long: number) => {
    for (let i = 0; i < count; i++) {
      const at = next() * n, from = next() * n, size = 40 + next() * long, tone = next() > 0.5 ? 255 : 0;
      g.fillStyle = `rgba(${tone},${tone},${tone},${strength * (0.4 + next() * 0.6)})`;
      const w = 0.7 + next() * 1.6;
      for (const wrap of [0, -n]) if (down) g.fillRect(at, from + wrap, w, size); else g.fillRect(from + wrap, at, size, w);
    }
  };
  if (fabricId === "linen") { threads(1500, 0.2, true, 220); threads(1500, 0.24, false, 220); }
  else if (fabricId.endsWith("denim")) { threads(1700, 0.17, true, 330); threads(300, 0.07, false, 120); }
  else if (fabricId === "wool-suiting") { threads(1300, 0.1, true, 90); threads(1300, 0.1, false, 90); }
  else if (fabricId !== "silk-satin") { threads(600, 0.05, true, 140); threads(400, 0.04, false, 140); }
  return new CanvasTexture(canvas);
}
