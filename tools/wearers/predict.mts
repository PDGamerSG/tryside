// pnpm tsx tools/wearers/predict.mts: writes what Tryside says for every line of wear-test/tests.csv, before anyone gets dressed.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { MOVES, type Garment, type Move, type Verdict, type Zone } from "@/contracts";
import type { Collider } from "@/body/shape";
import { getFabric } from "@/fit/fabrics";
import { rateSize } from "@/fit/rate";
import { personFiles } from "@/lab/files";
import { measure, readSkeleton } from "@/lab/run";
import { WEAR, inputs, readTests, type Prediction } from "./tests";

const file = (path: string) => readFileSync(`public${path.split("?")[0]}`), out = `${WEAR}/predictions.json`;
const bodies = Object.fromEntries((["f", "m"] as const).map((sex) => { const f = personFiles(sex), rig = file(f.rig); return [sex, { collider: JSON.parse(file(f.collider).toString()) as Collider, skeleton: readSkeleton(rig.buffer.slice(rig.byteOffset, rig.byteOffset + rig.byteLength) as ArrayBuffer) }]; }));
const known: Record<string, Prediction> = existsSync(out) ? JSON.parse(readFileSync(out, "utf8")) : {};
for (const t of readTests()) {
  if (known[t.key]) { console.log(t.key, known[t.key].inputs === inputs(t) ? "already predicted" : "WAS PREDICTED FROM OTHER NUMBERS. Give the size another name to test it again."); continue; }
  const garment = { id: "worn", title: t.garment, kind: t.kind, sex: t.body.sex, fabricId: t.fabricId, sizes: [t.size], imageUrl: "", color: "#888888" } as Garment;
  // How far a hem rides up is not known without the cloth, so this checks tightness only.
  const runs = measure({ body: t.body, kind: t.kind, sizes: [t.size] }, bodies[t.body.sex]).map((r) => ({ ...r, rideUpCm: 0 }));
  const { moves } = rateSize(garment, t.size, t.body, getFabric(t.fabricId)!, runs);
  known[t.key] = {
    at: new Date().toISOString(), inputs: inputs(t),
    verdicts: Object.fromEntries(MOVES.map((m) => [m, moves.find((x) => x.move === m)!.verdict])) as Record<Move, Verdict>,
    where: Object.fromEntries(moves.flatMap((m) => (m.tightestZone ? [[m.move, m.tightestZone]] : []))) as Partial<Record<Move, Zone>>,
  };
  // Said aloud nowhere: the wearer must not hear it before they answer.
  console.log(t.key, "predicted");
}
writeFileSync(out, `${JSON.stringify(known, null, 1)}\n`);
