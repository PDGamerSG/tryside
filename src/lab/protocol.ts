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

/** Positions are tenths of a millimetre and strain is 1/500, so a full size run stays small in memory. */
export interface LabResult {
  move: Move;
  size: string;
  fps: number;
  frames: number;
  vertices: number;
  positions: Int16Array;
  strain: Uint8Array;
  summary: Omit<SimResult, "positions" | "strain">;
  shape: BodyShape;
  /** Turn of the left and right upper arm in each frame, radians, that keeps this body's hands off its hips. */
  turns: Float32Array;
  /** Height of the stool or step the move uses, metres. */
  propY: number | null;
  ms: number;
}

export const POSITION_UNIT = 1 / 10_000;
export const STRAIN_UNIT = 1 / 500;

export type ToWorker = { id: number; job: LabJob };
export type FromWorker = { id: number; result: LabResult } | { id: number; error: string };

/** The stool in the sit move, metres. Its centre is this far behind the standing point at scale 1. */
export const SEAT = { radius: 0.24, back: 0.36 };
