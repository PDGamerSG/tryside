/** Shared types. See docs/contracts.md for units and meaning. */

export const ZONES = ["bust", "waist", "hip", "thigh", "upperarm", "neck"] as const;
export type Zone = (typeof ZONES)[number];

export const MOVES = ["walk", "sit", "reach", "bend", "climb"] as const;
export type Move = (typeof MOVES)[number];

export type BodySex = "f" | "m";

/** Shopper body, tape measurements in centimetres. */
export interface BodyMeasurements {
  sex: BodySex;
  heightCm: number;
  girths: Partial<Record<Zone, number>>;
}

export interface Fabric {
  id: string;
  label: string;
  /** Strain at which the cloth starts to feel tight, e.g. 0.03 for denim. */
  comfortStretch: number;
  /** Strain past which the cloth would not physically stretch. */
  maxStretch: number;
  /** Kilograms per square metre. */
  weight: number;
  /** 0 is silk-soft, 1 is board-stiff. */
  bend: number;
  /** Grip on skin, 0 to 1. */
  friction: number;
}

export type GarmentKind = "tee" | "shirt" | "trousers" | "dress";

/** One row of a size chart: garment circumferences in centimetres. */
export interface GarmentSize {
  label: string;
  girths: Partial<Record<Zone, number>>;
  /** Overall garment length in centimetres. */
  lengthCm?: number;
}

export interface Garment {
  id: string;
  title: string;
  kind: GarmentKind;
  /** Trousers that stay close to the calf instead of falling straight. */
  cut?: "slim";
  sex: BodySex | "unisex";
  fabricId: string;
  sizes: GarmentSize[];
  /** Public path or HTTPS URL of the product photo. */
  imageUrl: string;
  color: string;
  /** Front view cut out of a shopper's own garment photo, for the 3D cloth. Browser only. */
  printUrl?: string;
  priceCents?: number;
  currency?: string;
  /** What to show first: a size that fails and the one that does not, in the move that tells them apart on our sample body. */
  opening?: { size: string; against: string; move: Move };
}

/** Flat arrays so the template can be sent to a worker without copying. */
export interface GarmentTemplate {
  id: string;
  kind: GarmentKind;
  sex: BodySex;
  /** xyz per vertex in the bind pose on the neutral body, metres. */
  positions: number[];
  uvs: number[];
  /** Three vertex indices per triangle. */
  triangles: number[];
  /** Two vertex indices per edge. */
  edges: number[];
  /** Per edge: length around the body, metres. */
  edgeDu: number[];
  /** Per edge: length along the body, metres. */
  edgeDv: number[];
  /** Per edge: index into ZONES. */
  edgeZone: number[];
  /** Per vertex: 1 is held to the body (waistband, collar), 0 is free. */
  hold: number[];
  /** Vertex indices of the hem loop used to measure ride-up. */
  hem: number[];
  /** Circumference of the template itself in each zone, centimetres. */
  templateGirths: Partial<Record<Zone, number>>;
  templateLengthCm: number;
  /** Tops and dresses: tape heights in metres, and the template's own girth in cm at each height y. */
  seam?: { tapes: Record<"bust" | "waist" | "hip", number>; y: number[]; cm: number[] };
  /** Four bone indices and four weights per vertex. */
  skinIndex: number[];
  skinWeight: number[];
  /** Bone names that skinIndex points into. */
  bones: string[];
}

/** A posed, shaped body over time. Every Float32Array is frames * vertices * 3. */
export interface BodyMotion {
  move: Move;
  fps: number;
  frames: number;
  bodyVertexCount: number;
  /** Per body vertex: 1 upper arm, 2 forearm or hand, 0 anything else. Keeps trunk cloth off the arms. */
  arms?: Uint8Array;
  bodyPositions: Float32Array;
  bodyNormals: Float32Array;
  /** Garment vertices carried by the skeleton alone, before any cloth physics. */
  garmentTargets: Float32Array;
}

export interface SimInput {
  template: GarmentTemplate;
  size: GarmentSize;
  fabric: Fabric;
  motion: BodyMotion;
  /** Solver steps per frame. */
  substeps?: number;
}

export interface ZoneStrain {
  zone: Zone;
  /** 95th percentile strain in the zone at its worst frame. */
  peak: number;
  /** Frame index of that worst moment. */
  frame: number;
}

export interface SimResult {
  move: Move;
  size: string;
  frames: number;
  /** frames * garment vertices * 3. */
  positions: Float32Array;
  /** frames * garment vertices, strain around the body. */
  strain: Float32Array;
  zones: ZoneStrain[];
  /** Largest upward hem movement relative to the body, centimetres. */
  rideUpCm: number;
  worstFrame: number;
}

export type Verdict = "good" | "snug" | "tight" | "fail";
export type Confidence = "high" | "medium" | "low";

export interface MoveRating {
  move: Move;
  verdict: Verdict;
  /** 0 to 100, higher is freer. */
  score: number;
  tightestZone: Zone | null;
  peakStrain: number;
  rideUpCm: number;
  worstFrame: number;
}

export interface SizeRating {
  size: string;
  moves: MoveRating[];
  score: number;
  verdict: Verdict;
  /** True when the garment is far larger than the body. */
  baggy: boolean;
  /** True when the waistband may feel tight sitting down, which our body does not show. */
  waistMayPull?: boolean;
}

export interface FitReport {
  garmentId: string;
  sizes: SizeRating[];
  /** Null means not sure. */
  recommended: string | null;
  confidence: Confidence;
  /** Plain sentences explaining the decision. */
  reasons: string[];
}
