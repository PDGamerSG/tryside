import { FABRICS } from "@/fit/fabrics";
import { ZONES, type BodySex, type Garment, type GarmentKind, type GarmentSize, type Zone } from "@/contracts";
import { CHART_ZONES } from "./typical";

/** What a store writes on its button, as text. Nothing in it is trusted. */
export type StoreButton = Partial<Record<"title" | "kind" | "sex" | "fabric" | "sizes" | "color", unknown>>;

const KINDS: readonly GarmentKind[] = ["tee", "shirt", "trousers", "dress"];
const ZONE_NAMES: Record<string, Zone> = { chest: "bust", hips: "hip", "upper arm": "upperarm", bicep: "upperarm", ...Object.fromEntries(ZONES.map((z) => [z, z])) };
const MOST_SIZES = 12;

/** Reads "S: waist 72, hip 98, thigh 58; M: waist 77, hip 103, thigh 61", all the way round, in centimetres. */
export function readSizes(text: string): GarmentSize[] {
  const sizes = text.split(";").map((part) => part.trim()).filter(Boolean).map((part) => {
    const [label, rest] = [part.slice(0, part.indexOf(":")).trim(), part.slice(part.indexOf(":") + 1)];
    if (!part.includes(":") || !label || label.length > 20) throw new Error(`Write each size as "M: waist 77, hip 103". Got "${part.slice(0, 60)}".`);
    const girths: Partial<Record<Zone, number>> = {};
    for (const item of rest.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      const [, name, cm] = /^([a-z ]+?)\s+(\d+(?:\.\d+)?)$/.exec(item) ?? [], zone = name && ZONE_NAMES[name];
      if (!zone) throw new Error(`Size ${label}: "${item.slice(0, 40)}" is not a measurement we know.`);
      if (Number(cm) < 15 || Number(cm) > 230) throw new Error(`Size ${label}: ${zone} ${cm} cm is out of range. Use the garment's own girth, in centimetres.`);
      girths[zone] = Number(cm);
    }
    return { label, girths };
  });
  if (new Set(sizes.map((s) => s.label)).size !== sizes.length) throw new Error("Two sizes have the same name.");
  return sizes;
}

/** Turns a store's button into a garment to test, or says in plain words what is missing on it. */
export function storeGarment(b: StoreButton): Pick<Garment, "title" | "kind" | "sex" | "fabricId" | "sizes" | "color"> {
  const kind = KINDS.find((k) => k === b.kind);
  if (!kind) throw new Error(`Set data-kind to one of ${KINDS.join(", ")}.`);
  const sex = (["f", "m"] as const satisfies readonly BodySex[]).find((s) => s === b.sex);
  if (!sex || (kind === "dress" && sex === "m")) throw new Error(kind === "dress" ? "Set data-sex to f. Dresses are tested on the women's body." : "Set data-sex to f or m.");
  const fabric = FABRICS.find((f) => f.id === b.fabric);
  if (!fabric) throw new Error(`Set data-fabric to one of ${FABRICS.map((f) => f.id).join(", ")}.`);
  const sizes = readSizes(typeof b.sizes === "string" ? b.sizes : "");
  if (!sizes.length || sizes.length > MOST_SIZES) throw new Error(`Set data-sizes, with 1 to ${MOST_SIZES} sizes.`);
  for (const s of sizes) {
    const missing = CHART_ZONES[kind].filter((z) => s.girths[z] === undefined);
    if (missing.length) throw new Error(`Size ${s.label} needs ${missing.join(" and ")}.`);
  }
  const color = typeof b.color === "string" && /^#[0-9a-f]{6}$/i.test(b.color) ? b.color : "#8a8a86";
  return { title: (typeof b.title === "string" && b.title.trim().slice(0, 120)) || "This garment", kind, sex, fabricId: fabric.id, sizes, color };
}
