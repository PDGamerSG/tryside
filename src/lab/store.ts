"use client";
import { create } from "zustand";
import { MOVES, type BodyMeasurements, type FitReport, type Garment, type Move } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { decidingSize, earlyAnswer, type EarlyAnswer } from "@/fit/early";
import { buildReport } from "@/fit/rate";
import type { Finish } from "@/components/stage/dummy";
import type { Marks } from "@/components/stage/garment";
import { CHART_ZONES } from "@/lib/typical";
import { DEFAULT_BODY, sizeFor } from "./defaults";
import { advisedPair } from "./pair";
import { labPool } from "./pool";
import type { LabResult, Measured } from "./protocol";

interface LabState {
  garment: Garment | null;
  body: BodyMeasurements;
  size: string;
  move: Move;
  results: Record<string, LabResult>;
  /** Tightness of every run, known long before the cloth is. */
  measured: Record<string, Measured>;
  /** The advice, once the runs still going can no longer change it. */
  early: EarlyAnswer | null;
  report: FitReport | null;
  error: string | null;
  playing: boolean;
  slow: boolean;
  /** How stretch is drawn on the cloth. */
  marks: Marks;
  /** A second size to stand beside the first, or none. */
  against: string | null;
  /** A lifelike person instead of the test dummy. */
  person: boolean;
  /** Shows the clothes with nobody in them, for product pictures. */
  empty: boolean;
  /** True once the 3D view has failed to start. */
  unseen: boolean;
  /** Steps of an eighth of a circle the view has been turned by hand. */
  turned: number;
  /** Whose measurements these are: our sample's, worked out from a usual size such as "M", or the shopper's own. A usual size is still known after they correct a measurement. */
  whose: { kind: "sample" } | { kind: "own"; size?: string } | { kind: "usual"; size: string };
  /** Who chose the sizes on the stage. While nobody has, the stage follows the advice. */
  held: false | "opening" | "picked";
  /** The shopper chose the move, so new advice brings its sizes but leaves the move. */
  moved: boolean;
  finish: Finish;
  frame: number;
  /** Starts testing every size. `first` is the size and move to show, and so to work out, before the rest. */
  open: (garment: Garment, body?: BodyMeasurements, first?: { size: string; move: Move; against?: string; frame?: number }) => void;
  setBody: (body: BodyMeasurements, usual?: string) => void;
  /** Tests the same cut in another fabric. */
  setFabric: (fabricId: string) => void;
  select: (size: string, move: Move) => void;
  set: (part: Partial<Pick<LabState, "playing" | "slow" | "marks" | "frame" | "against" | "person" | "finish" | "empty" | "turned">>) => void;
}

export const key = (size: string, move: Move) => `${size}/${move}`;
/** People who ask for less motion get the held middle of a move, and can press play. */
const calm = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
/** Frames per move, for a run that is not in yet. */
const FRAMES: Record<Move, number> = { walk: 69, sit: 90, reach: 78, bend: 88, climb: 84 };
/** Two dummies need a wide screen. */
const wideEnough = () => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches;
const restFrame = (move: Move, run?: LabResult) => run?.summary.worstFrame ?? Math.floor(FRAMES[move] / 2);
/** A store may list its sizes in any order. The page compares neighbours, so they run from small to large. */
function smallFirst({ kind, sizes }: Garment) {
  const room = (s: Garment["sizes"][number]) => CHART_ZONES[kind].reduce((sum, z) => sum + (s.girths[z] ?? NaN), 0);
  return sizes.every((s) => Number.isFinite(room(s))) ? [...sizes].sort((a, b) => room(a) - room(b)) : sizes;
}
let run = 0;
// Only pages with a test load this file, and the test starts as soon as they are ready.
if (typeof Worker !== "undefined") labPool().warm();

export const useLab = create<LabState>((set, get) => {
  const start = () => {
    const { garment, body, size, move, against, whose } = get(), letter = whose.kind === "sample" ? undefined : whose.size;
    if (!garment) return;
    const usual = letter && sizeFor(garment.sizes, letter);
    const group = String(++run);
    labPool().drop(String(run - 1));
    set({ results: {}, measured: {}, early: null, report: null, error: null });
    const jobs = garment.sizes.flatMap((s) => MOVES.map((m) => ({ s, m })));
    // What the shopper is looking at comes first, then the rest of that size.
    const rank = (j: (typeof jobs)[number]) => (j.s.label === size ? 0 : j.s.label === against ? 0.5 : 2) + (j.m === move ? 0 : 1);
    jobs.sort((a, b) => rank(a) - rank(b));
    const fabric = getFabric(garment.fabricId)!;
    const known = () => {
      const { measured, results } = get();
      return Object.entries(measured).map(([k, r]) => ({ ...r, rideUpCm: results[k]?.summary.rideUpCm }));
    };
    const early = () => earlyAnswer(garment, body, fabric, known(), usual);
    let settled = false;
    /** Brings the advised size onto the stage, once for each test. */
    const settle = (answer: EarlyAnswer | null) => {
      if (settled || !answer) return;
      settled = true;
      if (get().held) return;
      const now = advisedPair(garment, answer, get().measured, fabric, get().move, wideEnough());
      if (!now) return;
      if (get().moved) now.move = get().move;
      const { size, against, move, playing, results } = get();
      if (now.size === size && now.against === against && now.move === move) return;
      set({ ...now, frame: playing ? 0 : restFrame(now.move, results[key(now.size, now.move)]) });
      labPool().hurry((j) => "move" in j && j.move === now.move && (j.size.label === now.size || j.size.label === now.against));
    };
    // The answer comes first: it needs no cloth, so it does not wait for any.
    labPool()
      .run({ body, kind: garment.kind, sizes: garment.sizes }, group)
      .then((all) => {
        if (group !== String(run)) return;
        set({ measured: Object.fromEntries(all.map((r) => [key(r.size, r.move), r])) });
        const answer = early();
        set({ early: answer });
        settle(answer);
        const wait = answer ? null : decidingSize(garment, body, fabric, known(), usual);
        if (wait) labPool().hurry((j) => "move" in j && j.size.label === wait);
      })
      .catch((e: Error) => group === String(run) && set({ error: e.message }));
    for (const { s, m } of jobs) {
      labPool()
        .run({ body, kind: garment.kind, cut: garment.cut, fabricId: garment.fabricId, size: s, move: m }, group)
        .then((r) => {
          if (group !== String(run)) return;
          const results = { ...get().results, [key(s.label, m)]: r };
          const all = Object.keys(results).length === jobs.length;
          const wide = Object.values(results);
          set({
            results,
            report: all ? buildReport(garment, body, fabric, wide.map((x) => ({ ...x.summary, positions: EMPTY, strain: EMPTY })), usual) : null,
          });
          if (!all && !get().early) set({ early: early() });
          settle(get().report ?? get().early);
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
    measured: {},
    early: null,
    report: null,
    error: null,
    // As the server draws it. Someone who asked for less motion gets it paused as soon as the page is theirs, just below.
    playing: true,
    slow: false,
    marks: "rings",
    against: null,
    person: false,
    empty: false,
    unseen: false,
    turned: 0,
    whose: { kind: "sample" },
    held: false,
    moved: false,
    finish: "bone",
    frame: 0,
    open: (given, body, first) => {
      const garment = { ...given, sizes: smallFirst(given) };
      const sex = garment.sex === "unisex" ? get().body.sex : garment.sex;
      const mid = garment.sizes[Math.floor((garment.sizes.length - 1) / 2)].label;
      set({ garment, body: body ?? (get().body.sex === sex ? get().body : DEFAULT_BODY[sex]), whose: body || get().body.sex === sex ? get().whose : { kind: "sample" }, size: first?.size ?? mid, move: first?.move ?? (garment.kind === "trousers" ? "sit" : "reach"), frame: first?.frame ?? (calm() ? restFrame(first?.move ?? (garment.kind === "trousers" ? "sit" : "reach")) : 0), against: first?.against ?? null, held: first ? "opening" : false, moved: false });
      start();
    },
    setFabric: (fabricId) => { const { garment } = get(); if (garment && fabricId !== garment.fabricId) { set({ garment: { ...garment, fabricId }, held: get().held === "picked" ? "picked" : false }); start(); } },
    setBody: (body, usual) => {
      const { whose, held } = get();
      // Another usual size is a new question. Another height or waist is the same one, asked again.
      const again = !usual || (whose.kind === "usual" && whose.size === usual);
      set({ body, whose: usual ? { kind: "usual", size: usual } : { kind: "own", size: whose.kind === "sample" ? undefined : whose.size }, held: held === "picked" && again ? "picked" : false });
      start();
    },
    select: (size, move) => {
      set({ size, move, moved: get().moved || move !== get().move, held: size === get().size ? get().held : "picked", against: get().against === size ? null : get().against, frame: get().playing ? 0 : restFrame(move, get().results[key(size, move)]) });
      const { against, results } = get();
      const missing = [size, against].filter((x) => x && !results[key(x, move)]);
      if (missing.length) labPool().hurry((j) => "move" in j && j.move === move && missing.includes(j.size.label));
    },
    set: (part) => {
      set(part.against === undefined ? part : { ...part, held: "picked" });
      const { against, move, results } = get();
      if (part.against && !results[key(part.against, move)]) labPool().hurry((j) => "move" in j && j.move === move && j.size.label === against);
    },
  };
});

if (calm()) useLab.setState({ playing: false });

const EMPTY = new Float32Array(0);
