"use client";
import { create } from "zustand";
import { MOVES, type BodyMeasurements, type FitReport, type Garment, type Move } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { buildReport } from "@/fit/rate";
import { DEFAULT_BODY } from "./defaults";
import { labPool } from "./pool";
import type { LabResult } from "./protocol";

interface LabState {
  garment: Garment | null;
  body: BodyMeasurements;
  size: string;
  move: Move;
  results: Record<string, LabResult>;
  report: FitReport | null;
  error: string | null;
  playing: boolean;
  slow: boolean;
  heat: boolean;
  frame: number;
  /** Starts testing every size. `first` is the size and move to show, and so to work out, before the rest. */
  open: (garment: Garment, body?: BodyMeasurements, first?: { size: string; move: Move }) => void;
  setBody: (body: BodyMeasurements) => void;
  select: (size: string, move: Move) => void;
  set: (part: Partial<Pick<LabState, "playing" | "slow" | "heat" | "frame">>) => void;
}

export const key = (size: string, move: Move) => `${size}/${move}`;
let run = 0;

export const useLab = create<LabState>((set, get) => {
  const start = () => {
    const { garment, body, size, move } = get();
    if (!garment) return;
    const group = String(++run);
    labPool().drop(String(run - 1));
    set({ results: {}, report: null, error: null });
    const jobs = garment.sizes.flatMap((s) => MOVES.map((m) => ({ s, m })));
    // What the shopper is looking at comes first, then the rest of that size.
    const rank = (j: (typeof jobs)[number]) => (j.s.label === size ? 0 : 2) + (j.m === move ? 0 : 1);
    jobs.sort((a, b) => rank(a) - rank(b));
    for (const { s, m } of jobs) {
      labPool()
        .run({ body, kind: garment.kind, cut: garment.cut, fabricId: garment.fabricId, size: s, move: m }, group)
        .then((r) => {
          if (group !== String(run)) return;
          const results = { ...get().results, [key(s.label, m)]: r };
          const fabric = getFabric(garment.fabricId)!;
          const all = Object.keys(results).length === jobs.length;
          const wide = Object.values(results);
          set({
            results,
            report: all ? buildReport(garment, body, fabric, wide.map((x) => ({ ...x.summary, positions: EMPTY, strain: EMPTY }))) : null,
          });
        })
        .catch((e: Error) => group === String(run) && set({ error: e.message }));
    }
  };
  return {
    garment: null,
    body: DEFAULT_BODY.f,
    size: "M",
    move: "sit",
    results: {},
    report: null,
    error: null,
    playing: true,
    slow: false,
    heat: true,
    frame: 0,
    open: (garment, body, first) => {
      const sex = garment.sex === "unisex" ? get().body.sex : garment.sex;
      const mid = garment.sizes[Math.floor((garment.sizes.length - 1) / 2)].label;
      set({ garment, body: body ?? (get().body.sex === sex ? get().body : DEFAULT_BODY[sex]), size: first?.size ?? mid, move: first?.move ?? (garment.kind === "trousers" ? "sit" : "reach"), frame: 0 });
      start();
    },
    setBody: (body) => { set({ body }); start(); },
    select: (size, move) => set({ size, move, frame: 0, playing: true }),
    set: (part) => set(part),
  };
});

const EMPTY = new Float32Array(0);
