"use client";
import { useLoader } from "@react-three/fiber";
import { Suspense, useMemo, type RefObject } from "react";
import { FileLoader, Vector2 } from "three";
import type { BodySex, Garment, GarmentTemplate } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { SEAT, type LabResult } from "@/lab/protocol";
import { asset } from "@/lib/asset";
import { templatePath } from "@/lib/catalog";
import { Dummy, type Finish } from "./dummy";
import { GarmentMesh, type Marks } from "./garment";
import { Human } from "./human";
import { Unless } from "./lazy";

function useTemplate(garment: Garment, sex: BodySex) {
  const text = useLoader(FileLoader, asset(templatePath(garment, sex))) as string;
  return useMemo(() => JSON.parse(text) as GarmentTemplate, [text]);
}

/** What a move needs to stand or sit on: a painted display drum, or a box to climb. */
function Prop({ result, skirt }: { result: LabResult; skirt: boolean }) {
  const { move, propY: y, shape: { scale } } = result;
  if (y === null) return null;
  const paint = <meshStandardMaterial color="#f7f5ee" roughness={0.7} />;
  if (move === "sit") {
    const top = Math.max(0.1, y - 0.004), r = SEAT.radius - (skirt ? 0.05 : 0.008); // A skirt bends over the rim in steps, and the rim must not show between them, so under one it is smaller and rounded off.
    return (
      <group position={[0, 0, -SEAT.back * scale]}>
        {skirt ? <mesh castShadow receiveShadow><latheGeometry args={[[[0, top - 0.004], [r - 0.07, top - 0.004], [r - 0.02, top - 0.03], [r, top - 0.075], [r, 0]].map(([x, y]) => new Vector2(x, y)).reverse(), 72]} />{paint}</mesh>
          : <mesh position={[0, top / 2, 0]} castShadow receiveShadow><cylinderGeometry args={[r, r, top, 72]} />{paint}</mesh>}
        <mesh position={[0, 0.03, 0]}><cylinderGeometry args={[r + 0.001, r + 0.001, 0.05, 72, 1, true]} /><meshStandardMaterial color="#101b3b" roughness={0.6} /></mesh>
      </group>
    );
  }
  const top = Math.max(0.05, y - 0.012);
  return (
    <group position={[0.12 * scale, 0, 0.32 * scale]}>
      <mesh position={[0, top / 2, 0]} castShadow receiveShadow><boxGeometry args={[0.3, top, 0.34]} />{paint}</mesh>
      <mesh position={[0, 0.03, 0]}><boxGeometry args={[0.302, 0.05, 0.342]} /><meshStandardMaterial color="#101b3b" roughness={0.6} /></mesh>
    </group>
  );
}

export interface Shown { result: LabResult; garment: Garment; sex: BodySex }
interface Props { shown: Shown; frame: RefObject<number>; marks: Marks; person?: boolean; empty?: boolean; finish?: Finish; /** Where it stands: sideways and forwards, metres. */
  at?: [number, number]; children?: React.ReactNode }

/** One body in one size, doing one move. */
export function Figure(props: Props) {
  return <Suspense fallback={null}><Body {...props} /></Suspense>;
}

function Body({ shown: { result, garment, sex }, frame, marks, person = false, empty = false, finish, at = [0, 0], children }: Props) {
  const template = useTemplate(garment, sex), fabric = getFabric(garment.fabricId);
  if (!fabric || result.vertices !== template.positions.length / 3) return null;
  const wearer = { sex, kind: garment.kind, template, shape: result.shape, turns: result.turns, move: result.move, fps: result.fps, frame };
  return (
    <>
      <group position={[at[0], 0, at[1]]}>
        {/* The person is a much larger download, so the dummy stands in until they arrive. */}
        {empty ? null : person ? <Unless broken={<Dummy {...wearer} finish={finish} />}><Suspense fallback={<Dummy {...wearer} finish={finish} />}><Human {...wearer} /></Suspense></Unless> : <Dummy {...wearer} finish={finish} />}
        <GarmentMesh garment={garment} sex={sex} template={template} result={result} fabric={fabric} marks={marks} frame={frame} />
        {!empty && <Prop result={result} skirt={garment.kind === "dress"} />}
      </group>
      {children}
    </>
  );
}
