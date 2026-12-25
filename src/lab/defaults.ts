import type { BodyMeasurements, BodySex } from "@/contracts";

export const DEFAULT_BODY: Record<BodySex, BodyMeasurements> = {
  f: { sex: "f", heightCm: 165, girths: { bust: 92, waist: 74, hip: 100 } },
  m: { sex: "m", heightCm: 176, girths: { bust: 100, waist: 86, hip: 100 } },
};

const f = (heightCm: number, bust: number, waist: number, hip: number): BodyMeasurements => ({ sex: "f", heightCm, girths: { bust, waist, hip } });
const m = (heightCm: number, bust: number, waist: number, hip: number): BodyMeasurements => ({ sex: "m", heightCm, girths: { bust, waist, hip } });
/** Ready bodies for anyone without a tape measure to hand. The first is the default. */
export const SAMPLE_BODIES: Record<BodySex, BodyMeasurements[]> = {
  f: [DEFAULT_BODY.f, f(155, 84, 66, 90), f(168, 104, 88, 114), f(178, 96, 78, 104)],
  m: [DEFAULT_BODY.m, m(168, 92, 78, 92), m(180, 112, 100, 110), m(190, 104, 90, 104)],
};
