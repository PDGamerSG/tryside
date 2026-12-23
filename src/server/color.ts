export type Lab = [number, number, number];

const LINEAR = Float64Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116);

/** 8-bit sRGB to CIELAB, D65. */
export function rgbToLab(r: number, g: number, b: number): Lab {
  const R = LINEAR[r];
  const G = LINEAR[g];
  const B = LINEAR[b];
  const x = f((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / 0.95047);
  const y = f(0.2126729 * R + 0.7151522 * G + 0.072175 * B);
  const z = f((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

export function labToHex([L, a, b]: Lab): string {
  const inv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (t - 16 / 116) / (24389 / 27 / 116));
  const fy = (L + 16) / 116;
  const x = 0.95047 * inv(fy + a / 500);
  const y = inv(fy);
  const z = 1.08883 * inv(fy - b / 200);
  const channel = (v: number) => {
    const c = v <= 0.0031308 ? 12.92 * v : 1.055 * Math.max(v, 0) ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, c)) * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(3.2404542 * x - 1.5371385 * y - 0.4985314 * z)}${channel(
    -0.969266 * x + 1.8760108 * y + 0.041556 * z,
  )}${channel(0.0556434 * x - 0.2040259 * y + 1.0572252 * z)}`;
}

export function hexToLab(hex: string): Lab | null {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex.trim());
  return m ? rgbToLab(parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)) : null;
}

const rad = (deg: number) => (deg * Math.PI) / 180;

/** CIEDE2000, following Sharma, Wu and Dalal (2005). */
export function ciede2000([L1, a1, b1]: Lab, [L2, a2, b2]: Lab): number {
  const cBar7 = ((Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2) ** 7;
  const G = 0.5 * (1 - Math.sqrt(cBar7 / (cBar7 + 25 ** 7)));
  const ap1 = (1 + G) * a1;
  const ap2 = (1 + G) * a2;
  const C1 = Math.hypot(ap1, b1);
  const C2 = Math.hypot(ap2, b2);
  const hue = (a: number, b: number) => (a === 0 && b === 0 ? 0 : ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360);
  const h1 = hue(ap1, b1);
  const h2 = hue(ap2, b2);

  let dh = 0;
  let hBar = h1 + h2;
  if (C1 * C2 !== 0) {
    dh = h2 - h1;
    if (dh > 180) dh -= 360;
    else if (dh < -180) dh += 360;
    if (Math.abs(h1 - h2) <= 180) hBar = (h1 + h2) / 2;
    else hBar = h1 + h2 < 360 ? (h1 + h2 + 360) / 2 : (h1 + h2 - 360) / 2;
  }
  const dL = L2 - L1;
  const dC = C2 - C1;
  const dH = 2 * Math.sqrt(C1 * C2) * Math.sin(rad(dh / 2));
  const LBar = (L1 + L2) / 2;
  const CBar = (C1 + C2) / 2;
  const T =
    1 -
    0.17 * Math.cos(rad(hBar - 30)) +
    0.24 * Math.cos(rad(2 * hBar)) +
    0.32 * Math.cos(rad(3 * hBar + 6)) -
    0.2 * Math.cos(rad(4 * hBar - 63));
  const SL = 1 + (0.015 * (LBar - 50) ** 2) / Math.sqrt(20 + (LBar - 50) ** 2);
  const SC = 1 + 0.045 * CBar;
  const SH = 1 + 0.015 * CBar * T;
  const RC = 2 * Math.sqrt(CBar ** 7 / (CBar ** 7 + 25 ** 7));
  const RT = -Math.sin(rad(60 * Math.exp(-(((hBar - 275) / 25) ** 2)))) * RC;
  return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

export interface Cluster {
  lab: Lab;
  /** Part of the sampled pixels, 0 to 1. */
  share: number;
}

const dist2 = (p: Lab, q: Lab) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;

/**
 * Main colours, largest first. Starting points are chosen by distance, not at
 * random, so the same picture always gives the same answer.
 */
export function mainColours(pixels: Lab[], k = 5): Cluster[] {
  if (pixels.length === 0) return [];
  const step = Math.max(1, Math.floor(pixels.length / 4000));
  const pts = pixels.filter((_, i) => i % step === 0);
  const mean: Lab = [0, 0, 0];
  for (const p of pts) for (let c = 0; c < 3; c++) mean[c] += p[c] / pts.length;
  let centres: Lab[] = [mean];
  while (centres.length < k) {
    let far = pts[0];
    let best = -1;
    for (const p of pts) {
      const d = Math.min(...centres.map((c) => dist2(p, c)));
      if (d > best) [best, far] = [d, p];
    }
    if (best < 9) break;
    centres.push(far);
  }
  let counts: number[] = [];
  for (let round = 0; round < 12; round++) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const p of pts) {
      let near = 0;
      for (let i = 1; i < centres.length; i++) if (dist2(p, centres[i]) < dist2(p, centres[near])) near = i;
      counts[near]++;
      for (let c = 0; c < 3; c++) sums[near][c] += p[c];
    }
    centres = centres.map((old, i) => (counts[i] ? (sums[i].map((s) => s / counts[i]) as Lab) : old));
  }
  // Folds and shadow split one cloth into several centres. Join those that look alike.
  const merged: Cluster[] = [];
  const order = centres.map((lab, i) => ({ lab, share: counts[i] / pts.length })).sort((x, y) => y.share - x.share);
  for (const c of order) {
    if (c.share === 0) continue;
    const home = merged.find((m) => ciede2000(m.lab, c.lab) < 8);
    if (!home) merged.push({ lab: [...c.lab] as Lab, share: c.share });
    else {
      const total = home.share + c.share;
      home.lab = home.lab.map((v, i) => (v * home.share + c.lab[i] * c.share) / total) as Lab;
      home.share = total;
    }
  }
  return merged.sort((x, y) => y.share - x.share);
}
