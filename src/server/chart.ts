import { type GarmentKind, type GarmentSize, ZONES, type Zone } from "../contracts";

export type Provenance = "read" | "guessed";
export type ChartField = Zone | "length";

/** Numbers exactly as printed, before any conversion. */
export interface RawChart {
  unit: "cm" | "in" | "unknown";
  /** garment: full circumference. flat: width laid flat, half of it. body: the body the size is meant for. */
  measures: "garment" | "flat" | "body" | "unknown";
  rows: { label: string; values: Partial<Record<ChartField, { min: number; max: number }>> }[];
}

export interface ReadSizes {
  sizes: GarmentSize[];
  /** By size label, then by zone or "length". */
  sources: Record<string, Partial<Record<ChartField, Provenance>>>;
  notes: string[];
}

const HEADINGS: [ChartField, RegExp][] = [
  ["bust", /\b(bust|chest|pit to pit)\b/i],
  ["waist", /\bwaist\b/i],
  ["hip", /\b(hips?|seat)\b/i],
  ["thigh", /\bthighs?\b/i],
  ["upperarm", /\b(upper ?arm|biceps?)\b/i],
  ["neck", /\b(neck|collar)\b/i],
  ["length", /^(?!.*\b(sleeve|arm|inseam|inside|leg)\b).*\blength\b/i],
];
const NUMBER = /^(\d{1,3}(?:\.\d+)?)\s*(?:(?:-|–|—|to)\s*(\d{1,3}(?:\.\d+)?))?\s*(?:cm|cms|in|inch|inches|")?$/i;

// A cell with a number in it is a value or a sentence, never a heading.
const heading = (cell: string) => /\d/.test(cell) ? undefined : HEADINGS.find(([, re]) => re.test(cell))?.[0];

/**
 * Reads a pasted table without any model. Only cells that are entirely a number
 * count, so a sentence in the text can never become a measurement.
 */
export function parseChartText(text: string): RawChart | null {
  const lines = text
    .slice(0, 20_000)
    .split(/\r?\n/)
    .map((l) => l.trim().replace(/^\||\|$/g, ""))
    .filter((l) => l && !/^[\s|:+-]+$/.test(l));
  let best: RawChart | null = null;
  const cellsRead = (c: RawChart | null) => c?.rows.reduce((n, r) => n + Object.keys(r.values).length, 0) ?? 0;
  for (let at = 0; at < Math.min(lines.length, 60); at++) {
    const split = splitter(lines[at]);
    const head = split(lines[at]);
    if (head.length < 2) continue;
    const table = [head];
    for (const line of lines.slice(at + 1)) {
      const cells = split(line);
      if (cells.length === head.length && cells.slice(1).some((c) => NUMBER.test(c))) table.push(cells);
    }
    if (table.length < 2) continue;
    const across = head.slice(1).some((c) => heading(c));
    const down = table.slice(1).some((r) => heading(r[0]));
    if (!across && !down) continue;
    const rows = across ? table : head.map((_, c) => table.map((r) => r[c]));
    const fields = rows[0].map((c, i) => (i === 0 ? undefined : heading(c)));
    const chart: RawChart = { unit: unitOf(text), measures: measuresOf(text), rows: [] };
    for (const row of rows.slice(1)) {
      const values: RawChart["rows"][number]["values"] = {};
      row.forEach((cell, i) => {
        const field = fields[i];
        const m = field && NUMBER.exec(cell);
        if (field && m && !values[field]) values[field] = { min: Number(m[1]), max: Number(m[2] ?? m[1]) };
      });
      if (Object.keys(values).length) chart.rows.push({ label: row[0], values });
    }
    // Text around the chart can look a little like a heading, so the fullest table wins.
    if (cellsRead(chart) > cellsRead(best)) best = chart;
  }
  return best;
}

function splitter(header: string): (line: string) => string[] {
  const by = header.includes("|")
    ? /\|/
    : header.includes("\t")
      ? /\t/
      : header.includes(",")
        ? /,/
        : header.includes(";")
          ? /;/
          : / {2,}/.test(header)
            ? / {2,}/
            : /\s+/;
  return (line) => line.split(by).map((c) => c.trim());
}

function unitOf(text: string): RawChart["unit"] {
  // A bare "in" is an ordinary word, so it only counts in brackets or after a number.
  const inches = /\binch(es)?\b|\(\s*in\s*\)|\d\s*("|in\b)/i.test(text);
  const cm = /\bcms?\b|centimet/i.test(text);
  return inches === cm ? "unknown" : inches ? "in" : "cm";
}

function measuresOf(text: string): RawChart["measures"] {
  if (/\b(laid flat|lying flat|flat measurements?|pit to pit|half chest)\b/i.test(text)) return "flat";
  if (/\bgarment (measurements?|size|dimensions?)|finished (garment )?measurements?/i.test(text)) return "garment";
  if (/\bbody (measurements?|size)|to fit\b/i.test(text)) return "body";
  return "unknown";
}

/** Typical room between body and garment, in centimetres. Used only when a chart lists body sizes. */
const EASE: Record<GarmentKind, Partial<Record<Zone, number>>> = {
  tee: { bust: 8, waist: 12, hip: 8, upperarm: 7, neck: 4 },
  shirt: { bust: 12, waist: 16, hip: 10, upperarm: 9, neck: 2 },
  trousers: { waist: 2, hip: 6, thigh: 6 },
  dress: { bust: 6, waist: 6, hip: 8, upperarm: 6, neck: 4 },
};
/** Stretchy cloth is cut close to the body. */
const EASE_SCALE: Record<string, number> = { "rib-knit": 0, "stretch-denim": 0.3 };

const PLAUSIBLE: Record<ChartField, [number, number]> = {
  bust: [50, 220],
  waist: [40, 220],
  hip: [50, 230],
  thigh: [25, 130],
  upperarm: [15, 90],
  neck: [25, 80],
  length: [20, 180],
};

/** Turns printed numbers into garment circumferences in centimetres, keeping track of what was assumed. */
export function toGarmentSizes(raw: RawChart, kind: GarmentKind, fabricId: string): ReadSizes {
  const notes: string[] = [];
  let unit = raw.unit;
  let measures = raw.measures;
  if (measures === "unknown") {
    measures = "body";
    notes.push("The chart doesn't say what it measures, so it was taken as body sizes.");
  }
  if (unit === "unknown") {
    const mids = raw.rows.flatMap((r) => (["bust", "waist", "hip"] as const).flatMap((z) => r.values[z]?.min ?? []));
    mids.sort((a, b) => a - b);
    unit = measures !== "flat" && mids.length > 0 && mids[mids.length >> 1] < 56 ? "in" : "cm";
    notes.push(`The chart doesn't name its unit, so ${unit === "in" ? "inches were" : "centimetres were"} assumed.`);
  }
  const assumed = raw.unit === "unknown" || measures === "body";
  if (measures === "body") notes.push("Garment sizes were estimated by adding typical room to the body sizes.");

  const sizes: GarmentSize[] = [];
  const sources: ReadSizes["sources"] = {};
  let dropped = 0;
  for (const row of raw.rows.slice(0, 20)) {
    const label = cleanText(row.label, 16);
    if (!label || Object.hasOwn(sources, label)) continue;
    const size: GarmentSize = { label, girths: {} };
    const from: Partial<Record<ChartField, Provenance>> = {};
    for (const field of [...ZONES, "length"] as ChartField[]) {
      const v = row.values[field];
      if (!v) continue;
      let cm = ((v.min + v.max) / 2) * (unit === "in" ? 2.54 : 1);
      if (field !== "length" && measures === "flat") cm *= 2;
      if (field !== "length" && measures === "body") {
        const ease = EASE[kind][field];
        if (ease === undefined) continue;
        cm += ease * (EASE_SCALE[fabricId] ?? 1);
      }
      const [low, high] = PLAUSIBLE[field];
      if (!(cm >= low && cm <= high)) {
        dropped++;
        continue;
      }
      cm = Math.round(cm * 10) / 10;
      if (field === "length") size.lengthCm = cm;
      else size.girths[field] = cm;
      from[field] = field === "length" ? (raw.unit === "unknown" ? "guessed" : "read") : assumed ? "guessed" : "read";
    }
    if (Object.keys(size.girths).length === 0) continue;
    sizes.push(size);
    sources[label] = from;
  }
  if (dropped) notes.push(`${dropped} value${dropped === 1 ? " was" : "s were"} left out because no garment could measure that.`);
  return { sizes, sources, notes };
}

/** Short label text only: letters, digits and a few separators. */
export function cleanText(text: string, max: number): string {
  return text
    .replace(/[^\p{L}\p{M}\p{N} ./+&'()-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max)
    .trim();
}
