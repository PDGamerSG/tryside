import type { BodyMeasurements, Garment, GarmentKind, GarmentSize, Move, SimResult } from "@/contracts";
import type { BodyShape } from "@/body/shape";

export interface LabJob {
  body: BodyMeasurements;
  kind: GarmentKind;
  cut?: Garment["cut"];
  fabricId: string;
  size: GarmentSize;
  move: Move;
}

/** Asks only how tight each size gets in every move. Quick, because it needs no cloth. */
export interface MeasureJob {
  body: BodyMeasurements;
  kind: GarmentKind;
  sizes: GarmentSize[];
}

/** What is known about a run before the cloth has been worked out: everything but the hem. */
export type Measured = Omit<SimResult, "positions" | "strain" | "rideUpCm"> & {
  /** How far the tightest place is stretched in each frame. */
  trace: number[];
};

/** Positions are tenths of a millimetre and strain is 1/500, so a full size run stays small in memory. */
export interface LabResult {
  move: Move;
  size: string;
  fps: number;
  frames: number;
  vertices: number;
  positions: Int16Array;
  strain: Uint8Array;
  summary: Measured & Pick<SimResult, "rideUpCm">;
  shape: BodyShape;
  /** Turns of the upper arms in each frame, radians, that fit the shared move to this body. See `carryArms`. */
  turns: Float32Array;
  /** Height of the stool or step the move uses, metres. */
  propY: number | null;
  ms: number;
}

export const POSITION_UNIT = 1 / 10_000;
export const STRAIN_UNIT = 1 / 500;

export type ToWorker = { id: number; job: LabJob | MeasureJob };
export type FromWorker = { id: number; result: LabResult | Measured[] } | { id: number; error: string };

/** The stool in the sit move, metres. Its centre is this far behind the standing point at scale 1. */
export const SEAT = { radius: 0.24, back: 0.36 };
