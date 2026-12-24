"use client";
import { Suspense, useEffect, useState, type RefObject } from "react";
import type { BodySex, Garment, GarmentTemplate } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { SEAT, type LabResult } from "@/lab/protocol";
import { asset } from "@/lib/asset";
import { templatePath } from "@/lib/catalog";
import { Dummy, type Finish } from "./dummy";
import { GarmentMesh, type Marks } from "./garment";
import { Human } from "./human";

function useTemplate(garment: Garment, sex: BodySex) {
  const url = asset(templatePath(garment, sex));
  const [hit, setHit] = useState<{ url: string; template: GarmentTemplate } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(url).then((r) => r.json()).then((template) => live && setHit({ url, template }));
    return () => { live = false; };
  }, [url]);
  return hit?.url === url ? hit.template : null;
}

/** What a move needs to stand or sit on: a painted display drum, or a box to climb. */
function Prop({ result }: { result: LabResult }) {
  const { move, propY: y, shape: { scale } } = result;
  if (y === null) return null;
  const paint = <meshStandardMaterial color="#f7f5ee" roughness={0.7} />;
  if (move === "sit") {
    const top = Math.max(0.1, y - 0.004), r = SEAT.radius - 0.008;
    return (
      <group position={[0, 0, -SEAT.back * scale]}>
        <mesh position={[0, top / 2, 0]} castShadow receiveShadow><cylinderGeometry args={[r, r, top, 72]} />{paint}</mesh>
        <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[r + 0.001, r + 0.001, 0.05, 72, 1, true]} /><meshStandardMaterial color="#101b3b" roughness={0.6} /></mesh>
      </group>
    );
  }
  const top = Math.max(0.05, y - 0.012);
  return (
    <group position={[0.1 * scale, 0, 0.3 * scale]}>
      <mesh position={[0, top / 2, 0]} castShadow receiveShadow><boxGeometry args={[0.44, top, 0.34]} />{paint}</mesh>
    </group>
  );
}

export interface Shown { result: LabResult; garment: Garment; sex: BodySex }
interface Props { shown: Shown; frame: RefObject<number>; marks: Marks; person?: boolean; empty?: boolean; finish?: Finish; /** Where it stands: sideways and forwards, metres. */
  at?: [number, number]; children?: React.ReactNode }

/** One body in one size, doing one move. */
export function Figure({ shown: { result, garment, sex }, frame, marks, person = false, empty = false, finish, at = [0, 0], children }: Props) {
  const template = useTemplate(garment, sex), fabric = getFabric(garment.fabricId);
  if (!template || !fabric || result.vertices !== template.positions.length / 3) return null;
  const wearer = { sex, kind: garment.kind, template, shape: result.shape, turns: result.turns, move: result.move, fps: result.fps, frame };
  return (
    <Suspense fallback={null}>
      <group position={[at[0], 0, at[1]]}>
        {/* The person is a much larger download, so the dummy stands in until they arrive. */}
        {empty ? null : person ? <Suspense fallback={<Dummy {...wearer} finish={finish} />}><Human {...wearer} /></Suspense> : <Dummy {...wearer} finish={finish} />}
        <GarmentMesh garment={garment} sex={sex} template={template} result={result} fabric={fabric} marks={marks} frame={frame} />
        {!empty && <Prop result={result} />}
      </group>
      {children}
    </Suspense>
  );
}
