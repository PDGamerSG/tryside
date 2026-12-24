import type { BodyMeasurements, BodySex } from "@/contracts";

export const DEFAULT_BODY: Record<BodySex, BodyMeasurements> = {
  f: { sex: "f", heightCm: 165, girths: { bust: 92, waist: 74, hip: 100 } },
  m: { sex: "m", heightCm: 176, girths: { bust: 100, waist: 86, hip: 100 } },
};
