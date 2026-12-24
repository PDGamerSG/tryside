import type { Garment, GarmentSize, GarmentTemplate, Zone } from "@/contracts";

type Row = [label: string, ...numbers: number[]];

/** Size charts list the garment's own circumferences, laid flat and doubled. */
const chart = (zones: (Zone | "length")[], rows: Row[]): GarmentSize[] =>
  rows.map(([label, ...n]) => {
    const size: GarmentSize = { label, girths: {} };
    zones.forEach((z, i) => (z === "length" ? (size.lengthCm = n[i]) : (size.girths[z] = n[i])));
    return size;
  });

const WOMENS_TROUSERS: Row[] = [["XS", 66, 94, 55], ["S", 70, 98, 57.5], ["M", 75, 103, 60.5], ["L", 81, 109, 64], ["XL", 88, 116, 68]];
const MENS_TROUSERS: Row[] = [["S", 77, 98, 58], ["M", 83, 104, 61.5], ["L", 89, 110, 65], ["XL", 96, 116, 68.5]];

export const GARMENTS: readonly Garment[] = [
  {
    id: "rigid-jean-f", title: "High-waist rigid denim jean", kind: "trousers", sex: "f", fabricId: "rigid-denim", color: "#2f4a78",
    sizes: chart(["waist", "hip", "thigh"], WOMENS_TROUSERS), imageUrl: "/products/rigid-jean-f.jpg", priceCents: 8900, currency: "USD",
  },
  {
    id: "stretch-jean-f", title: "Stretch denim skinny jean", kind: "trousers", cut: "slim", sex: "f", fabricId: "stretch-denim", color: "#23262d",
    sizes: chart(["waist", "hip", "thigh"], WOMENS_TROUSERS.map(([l, w, h, t]) => [l, w - 3, h - 5, t - 4])), imageUrl: "/products/stretch-jean-f.jpg", priceCents: 7900, currency: "USD",
  },
  {
    id: "satin-dress-f", title: "Satin A-line midi dress", kind: "dress", sex: "f", fabricId: "silk-satin", color: "#0f5a4a",
    sizes: chart(["bust", "waist", "hip"], [["XS", 86, 70, 98], ["S", 90, 74, 102], ["M", 95, 79, 107], ["L", 101, 85, 113], ["XL", 108, 92, 120]]), imageUrl: "/products/satin-dress-f.jpg", priceCents: 14900, currency: "USD",
  },
  {
    id: "poplin-shirt-f", title: "Band-collar poplin shirt", kind: "shirt", sex: "f", fabricId: "cotton-poplin", color: "#a9c6ea",
    sizes: chart(["bust", "waist", "hip", "upperarm"], [["XS", 88, 74, 96, 29], ["S", 92, 78, 100, 30.5], ["M", 97, 83, 105, 32.5], ["L", 103, 89, 111, 35], ["XL", 110, 96, 118, 38]]), imageUrl: "/products/poplin-shirt-f.jpg", priceCents: 6900, currency: "USD",
  },
  {
    id: "jersey-tee-f", title: "Cotton jersey tee", kind: "tee", sex: "f", fabricId: "cotton-jersey", color: "#f1f0ec",
    sizes: chart(["bust", "waist", "hip", "upperarm"], [["XS", 84, 78, 90, 29], ["S", 88, 82, 94, 30.5], ["M", 93, 87, 99, 32.5], ["L", 99, 93, 105, 35], ["XL", 106, 100, 112, 38]]), imageUrl: "/products/jersey-tee-f.jpg", priceCents: 2900, currency: "USD",
  },
  {
    id: "wool-trouser-m", title: "Tailored wool trouser", kind: "trousers", sex: "m", fabricId: "wool-suiting", color: "#4a4d55",
    sizes: chart(["waist", "hip", "thigh"], MENS_TROUSERS), imageUrl: "/products/wool-trouser-m.jpg", priceCents: 15900, currency: "USD",
  },
  {
    id: "linen-shirt-m", title: "Band-collar linen shirt", kind: "shirt", sex: "m", fabricId: "linen", color: "#e8dcc4",
    sizes: chart(["bust", "waist", "hip", "upperarm"], [["S", 98, 86, 96, 34], ["M", 104, 92, 102, 36], ["L", 110, 98, 108, 38.5], ["XL", 117, 106, 115, 41.5]]), imageUrl: "/products/linen-shirt-m.jpg", priceCents: 7900, currency: "USD",
  },
  {
    id: "jersey-tee-m", title: "Heavy cotton tee", kind: "tee", sex: "m", fabricId: "cotton-jersey", color: "#1d2f4f",
    sizes: chart(["bust", "waist", "hip", "upperarm"], [["S", 96, 92, 95, 36], ["M", 102, 98, 101, 38], ["L", 108, 104, 107, 40.5], ["XL", 115, 112, 114, 43.5]]), imageUrl: "/products/jersey-tee-m.jpg", priceCents: 3500, currency: "USD",
  },
];

export function getGarment(id: string): Garment | undefined {
  return GARMENTS.find((g) => g.id === id);
}

/** Which 3D pattern a garment is cut from. */
export const templatePath = (g: Pick<Garment, "kind" | "cut">, sex: GarmentTemplate["sex"]) => `/garments/${g.kind}${g.cut ? `-${g.cut}` : ""}-${sex}.json`;
