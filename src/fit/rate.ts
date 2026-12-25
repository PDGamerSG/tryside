import { snugWaist } from "./waist";
import {
  MOVES,
  type BodyMeasurements, type Confidence, type Fabric, type FitReport, type Garment, type GarmentKind,
  type GarmentSize, type Move, type MoveRating, type SimResult, type SizeRating, type Verdict, type Zone,
} from "../contracts";

/** What rating needs from a simulated move, without the heavy per-vertex arrays. */
export type RunSummary = Omit<SimResult, "positions" | "strain">;

const RANK: Record<Verdict, number> = { good: 0, snug: 1, tight: 2, fail: 3 };

/** Without these on both the shopper and the size chart, there is nothing to base an answer on. */
const NEEDED: Record<GarmentKind, readonly Zone[]> = {
  tee: ["bust"],
  shirt: ["bust"],
  trousers: ["waist", "hip"],
  dress: ["bust", "waist"],
};

/** Garment girth over body girth, minus one, past which it looks oversized. Judgement calls. */
const BAGGY: Record<GarmentKind, Partial<Record<Zone, number>>> = {
  tee: { bust: 0.2 },
  shirt: { bust: 0.22 },
  trousers: { waist: 0.12, hip: 0.15 },
  dress: { bust: 0.16, waist: 0.2 },
};

/** Hem travel that a shopper would notice and have to tug back, centimetres. */
const RIDE_NOTICED = 5;
const RIDE_ANNOYING = 10;
/** Strain steps smaller than this are within what the simulation can tell apart. */
const RESOLUTION = 0.01;
/** Scores nearer than this could swap places on rounding alone. */
const TOO_CLOSE = 3;
/**
 * Below this a size is comfortable but close to its limit. Stretchy cloth can be worn far smaller
 * than anyone would buy it, so the advice looks for real ease before settling for "it goes on".
 */
const RELAXED = 90;

export const WHEN: Record<Move, string> = {
  walk: "when you walk",
  sit: "when you sit",
  reach: "when you reach up",
  bend: "when you bend over",
  climb: "when you climb stairs",
};

function zoneWord(zone: Zone, sex: BodyMeasurements["sex"]): string {
  if (zone === "bust") return sex === "f" ? "bust" : "chest";
  return zone === "upperarm" ? "upper arm" : zone;
}

function listWords(words: string[]): string {
  return words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Said when the test is certain, and the answer is no. */
export const NONE_FIT = "None of the sizes moves comfortably on your measurements.";

/** Strain where snug turns into tight: a third of the way from comfortable to the cloth's limit. */
export const snugLimit = (fabric: Fabric) => fabric.comfortStretch + (fabric.maxStretch - fabric.comfortStretch) / 3;

function strainVerdict(strain: number, fabric: Fabric): Verdict {
  if (!(strain < fabric.maxStretch)) return "fail";
  if (strain <= fabric.comfortStretch) return "good";
  return strain <= snugLimit(fabric) ? "snug" : "tight";
}

function strainScore(strain: number, fabric: Fabric): number {
  const points: [number, number][] = [
    [0, 100], [fabric.comfortStretch, 80], [snugLimit(fabric), 60], [fabric.maxStretch, 25], [fabric.maxStretch * 2, 0],
  ];
  if (!Number.isFinite(strain)) return 0;
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1], [x1, y1] = points[i];
    if (strain <= x1) return y0 + ((y1 - y0) * (strain - x0)) / (x1 - x0);
  }
  return 0;
}

function rateMove(result: RunSummary, fabric: Fabric): MoveRating {
  let tightest: Zone | null = null;
  let peak = 0;
  let broken = !Number.isFinite(result.rideUpCm);
  for (const z of result.zones) {
    if (!Number.isFinite(z.peak)) broken = true;
    else if (z.peak > peak) {
      peak = z.peak;
      tightest = z.zone;
    }
  }
  if (broken) peak = NaN;
  let verdict = strainVerdict(peak, fabric);
  if (verdict === "good" && result.rideUpCm > RIDE_ANNOYING) verdict = "snug";
  const ride = Math.min(20, Math.max(0, result.rideUpCm - RIDE_NOTICED) * 2);
  return {
    move: result.move,
    verdict,
    score: broken ? 0 : Math.round(Math.max(0, strainScore(peak, fabric) - ride)),
    tightestZone: peak > 0.002 ? tightest : null,
    peakStrain: peak,
    rideUpCm: result.rideUpCm,
    worstFrame: result.worstFrame,
  };
}

function isBaggy(garment: Garment, size: GarmentSize, body: BodyMeasurements): boolean {
  return Object.entries(BAGGY[garment.kind]).some(([zone, limit]) => {
    const cloth = size.girths[zone as Zone], skin = body.girths[zone as Zone];
    return cloth !== undefined && skin !== undefined && cloth / skin - 1 > limit;
  });
}

/** Rates one size. `results` may hold any number of moves, for any sizes; others are ignored. */
export function rateSize(
  garment: Garment, size: GarmentSize, body: BodyMeasurements, fabric: Fabric, results: RunSummary[],
): SizeRating {
  const moves = results
    .filter((r) => r.size === size.label)
    .sort((a, b) => MOVES.indexOf(a.move) - MOVES.indexOf(b.move))
    .map((r) => rateMove(r, fabric));
  const scores = moves.map((m) => m.score);
  // A size is only as wearable as its worst move, but the others still count for something.
  const score = scores.length
    ? Math.round(0.6 * Math.min(...scores) + (0.4 * scores.reduce((a, b) => a + b, 0)) / scores.length)
    : 0;
  const verdict = moves.reduce<Verdict>((worst, m) => (RANK[m.verdict] > RANK[worst] ? m.verdict : worst), moves.length ? "good" : "fail");
  return { size: size.label, moves, score, verdict, baggy: isBaggy(garment, size, body), ...(snugWaist(garment, size.label, body) && { waistMayPull: true }) };
}

/** The move that decided the size's verdict, in words. */
function describe(rating: SizeRating, sex: BodyMeasurements["sex"]): string {
  const worst = rating.moves.reduce((a, b) =>
    RANK[b.verdict] > RANK[a.verdict] || (b.verdict === a.verdict && b.score < a.score) ? b : a);
  const where = worst.tightestZone ? ` at the ${zoneWord(worst.tightestZone, sex)}` : "";
  const when = WHEN[worst.move];
  if (!Number.isFinite(worst.peakStrain)) return `We could not test ${rating.size} properly ${when}.`;
  switch (rating.verdict) {
    case "good": return `${rating.size} moves freely in every move we tested.`;
    case "snug":
      return worst.rideUpCm > RIDE_ANNOYING
        ? `${rating.size} rides up about ${Math.round(worst.rideUpCm)} cm ${when}.`
        : `${rating.size} feels snug${where} ${when}.`;
    case "tight": return `${rating.size} pulls${where} ${when}.`;
    case "fail": return `${rating.size} is too small${where}: the fabric cannot stretch enough ${when}.`;
  }
}

export function buildReport(
  garment: Garment, body: BodyMeasurements, fabric: Fabric, results: RunSummary[], usual?: string,
): FitReport {
  const sizes = garment.sizes.map((size) => rateSize(garment, size, body, fabric, results));
  const report = (recommended: string | null, confidence: Confidence, reasons: string[]): FitReport => ({
    garmentId: garment.id, sizes, recommended, confidence, reasons,
  });
  const notSure = (...reasons: string[]) => report(null, "low", reasons);

  const needed = NEEDED[garment.kind];
  const words = (zones: readonly Zone[]) => listWords(zones.map((z) => zoneWord(z, body.sex)));
  const known = (n: number | undefined) => n !== undefined && Number.isFinite(n) && n > 0;
  const missingBody = needed.filter((z) => !known(body.girths[z]));
  if (missingBody.length) return notSure(`We need your ${words(missingBody)} measurement to be sure about this one.`);
  const missingChart = needed.filter((z) => !garment.sizes.some((s) => known(s.girths[z])));
  if (missingChart.length) return notSure(`The size chart does not give the ${words(missingChart)}, so we cannot tell the sizes apart.`);

  const chart = new Map(garment.sizes.map((s) => [s.label, s]));
  const roomOf = (label: string) => needed.reduce((sum, z) => sum + (chart.get(label)!.girths[z] ?? 0), 0);
  const tested = sizes
    .filter((s) => s.moves.length > 0 && needed.every((z) => known(chart.get(s.size)!.girths[z])))
    .sort((a, b) => roomOf(a.size) - roomOf(b.size));
  if (!tested.length) return notSure("We have not been able to test any size yet.");

  const wearable = (s: SizeRating) => RANK[s.verdict] <= RANK.snug;
  const fitted = tested.filter((s) => wearable(s) && !s.baggy);
  const good = fitted.filter((s) => s.verdict === "good");
  const byScore = [...fitted].sort((a, b) => b.score - a.score);
  // Someone who buys by letter keeps their letter wherever it really works. Another is advised only when theirs fails.
  let pick: SizeRating | undefined = good.find((s) => s.size === usual) ?? good.find((s) => s.score >= RELAXED) ?? [...good].sort((a, b) => b.score - a.score)[0];

  if (!pick && byScore.length > 1 && byScore[0].score - byScore[1].score < TOO_CLOSE) {
    const [a, b] = byScore;
    return notSure(`${a.size} and ${b.size} come out almost the same, so it is too close to call.`, describe(a, body.sex), describe(b, body.sex));
  }
  pick ??= byScore[0];

  if (!pick) {
    const loose = tested.find((s) => wearable(s) && s.baggy);
    if (!loose) {
      // Several sizes can be so small that all score nothing. The one that has to stretch least is the closest.
      const most = (s: SizeRating) => Math.max(...s.moves.map((m) => m.peakStrain));
      // A rising hem has nothing to do with being too small, so it is left out. That also makes the closest size known at once.
      const still = results.map((r) => (Number.isFinite(r.rideUpCm) ? { ...r, rideUpCm: 0 } : r));
      const best = tested.map((s) => rateSize(garment, chart.get(s.size)!, body, fabric, still)).sort((a, b) => b.score - a.score || most(a) - most(b))[0];
      return notSure(NONE_FIT, describe(best, body.sex).replace(`${best.size} `, `${best.size} comes closest, but it `));
    }
    if (loose === tested[0]) return notSure(`Even ${loose.size}, the smallest size, is much larger than your measurements.`);
    const below = tested[tested.indexOf(loose) - 1];
    return report(loose.size, "low", [`${loose.size} is the first size you can move in, but it will look loose.`, describe(below, body.sex)]);
  }

  const reasons = [describe(pick, body.sex)];
  const index = tested.indexOf(pick);
  const smaller = tested[index - 1];
  const larger = tested[index + 1];
  // The ease rule draws a sharp line. When a score lands beside it, the next size is as good an answer.
  const works = (s: SizeRating | undefined) => s?.verdict === "good" && !s.baggy;
  const rival = pick.verdict !== "good" ? undefined
    : works(smaller) && smaller.score < RELAXED && smaller.score > RELAXED - TOO_CLOSE ? smaller
    : works(larger) && Math.abs(pick.score - RELAXED) < TOO_CLOSE ? larger : undefined;
  if (rival) {
    const [close, roomy] = rival === smaller ? [rival, pick] : [pick, rival];
    reasons.push(`It is close between ${close.size} and ${roomy.size}. ${close.size} sits nearer the body, and ${roomy.size} gives more room.`);
  }
  if (smaller && rival !== smaller) reasons.push(smaller.verdict === "good" ? `${smaller.size} fits closer to the body and still moves with you.` : describe(smaller, body.sex));
  if (larger?.baggy) reasons.push(`${larger.size} would look loose on you.`);
  else if (larger && rival !== larger && pick.verdict === "good" && larger.verdict === "good") reasons.push(`${larger.size} works too if you like more room.`);

  let doubts = rival ? 1 : 0;
  if (pick.verdict !== "good") doubts++;
  if (pick.moves.length < MOVES.length) {
    doubts++;
    reasons.push(`We tested ${pick.moves.length} of ${MOVES.length} moves.`);
  }
  const peak = Math.max(...pick.moves.map((m) => m.peakStrain));
  const edges = [fabric.comfortStretch, snugLimit(fabric)];
  if (edges.some((edge) => Math.abs(peak - edge) < RESOLUTION / 2)) doubts++;
  const unmeasured = Object.keys(chart.get(pick.size)!.girths).filter(
    (z) => !needed.includes(z as Zone) && !known(body.girths[z as Zone]),
  ) as Zone[];
  if (unmeasured.length) {
    doubts++;
    reasons.push(`We estimated your ${words(unmeasured)} from your other measurements.`);
  }
  // A larger size that strains more means the simulation, not the garment, is the limit here.
  const peaks = tested.map((s) => Math.max(...s.moves.map((m) => m.peakStrain)));
  if (peaks.some((p, i) => i > 0 && p > peaks[i - 1] + 2 * RESOLUTION)) {
    doubts += 2;
    reasons.push("The sizes did not line up cleanly in our test, so treat this as a rough guide.");
  }
  return report(pick.size, doubts === 0 ? "high" : doubts === 1 ? "medium" : "low", reasons);
}
