import { z } from "zod";
import { type FitReport, type GarmentKind, MOVES, ZONES } from "../contracts";
import { FABRIC_IDS } from "./garment";

export const Id = z.string().regex(/^[A-Za-z0-9_.:-]{1,100}$/, "Use letters, digits, _ . : or -.");
/** One per click, made by the browser. */
export const RequestId = z.string().regex(/^[A-Za-z0-9_-]{8,128}$/, "Use 8 to 128 letters, digits, _ or -.");
export const PhotoId = z.string().regex(/^ph_[0-9a-f]{64}$/, "Not a photo id.");

export const Consent = { consent: z.literal(true), adult: z.literal(true) };

export const Kind = z.enum(["tee", "shirt", "trousers", "dress"] satisfies GarmentKind[]);
export const FabricId = z.enum(FABRIC_IDS);
const zone = z.enum(ZONES);
const verdict = z.enum(["good", "snug", "tight", "fail"]);

export const Body = z.object({
  sex: z.enum(["f", "m"]),
  heightCm: z.number().min(120).max(230),
  girths: z.partialRecord(zone, z.number().min(15).max(230)),
});

const MoveRating = z.object({
  move: z.enum(MOVES),
  verdict,
  score: z.number().min(0).max(100),
  tightestZone: zone.nullable(),
  peakStrain: z.number().min(-1).max(10),
  rideUpCm: z.number().min(-100).max(200),
  worstFrame: z.number().int().min(0),
});

export const Report = z
  .object({
    garmentId: Id,
    sizes: z
      .array(
        z.object({
          size: z.string().min(1).max(20),
          moves: z.array(MoveRating).min(1).max(MOVES.length),
          score: z.number().min(0).max(100),
          verdict,
          baggy: z.boolean(),
          waistMayPull: z.boolean().optional(),
        }),
      )
      .min(1)
      .max(20),
    recommended: z.string().max(20).nullable(),
    confidence: z.enum(["high", "medium", "low"]),
    reasons: z.array(z.string().max(300)).max(20),
  })
  .refine((r) => new Set(r.sizes.map((s) => s.size)).size === r.sizes.length, "Each size can appear once.")
  .refine((r) => r.sizes.every((s) => new Set(s.moves.map((m) => m.move)).size === s.moves.length), "Each move can appear once per size.")
  .refine((r) => r.recommended === null || r.sizes.some((s) => s.size === r.recommended), "The recommended size is not in the list.") satisfies z.ZodType<FitReport>;
