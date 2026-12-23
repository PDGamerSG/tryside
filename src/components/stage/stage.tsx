"use client";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { NeutralToneMapping, PerspectiveCamera } from "three";
import type { Garment, GarmentTemplate, Move } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { templatePath } from "@/lib/catalog";
import { key, useLab } from "@/lab/store";
import { SEAT, type LabResult } from "@/lab/protocol";
import { Cloth } from "./cloth";
import { Human } from "./human";

function useTemplate(garment: Garment, sex: "f" | "m") {
  const url = templatePath(garment, sex);
  const [hit, setHit] = useState<{ url: string; template: GarmentTemplate } | null>(null);
  useEffect(() => {
    let live = true;
    fetch(url).then((r) => r.json()).then((template) => live && setHit({ url, template }));
    return () => { live = false; };
  }, [url]);
  return hit?.url === url ? hit.template : null;
}

/** Advances the shared frame. Slow motion plays the seconds around the worst moment. */
function Clock({ result, frame }: { result: LabResult; frame: RefObject<number> }) {
  useFrame((_, dt) => {
    const s = useLab.getState();
    if (!s.playing) { frame.current = Math.min(s.frame, result.frames - 1); return; }
    const last = result.frames - 1;
    let f = frame.current + Math.min(dt, 0.1) * result.fps * (s.slow ? 0.22 : 1);
    if (s.slow) {
      const from = Math.max(0, result.summary.worstFrame - 16), to = Math.min(last, result.summary.worstFrame + 16);
      if (f > to || f < from) f = from;
    } else if (f > last) f = 0;
    frame.current = f;
    if (Math.abs(f - s.frame) > 0.45) s.set({ frame: f });
  });
  return null;
}

function Props3D({ move, y, scale }: { move: Move; y: number | null; scale: number }) {
  if (y === null) return null;
  if (move === "sit") {
    const top = Math.max(0.1, y - 0.004);
    return (
      <group position={[0, 0, -SEAT.back * scale]}>
        <mesh position={[0, top / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[SEAT.radius - 0.008, SEAT.radius, top, 48]} />
          <meshStandardMaterial color="#141414" roughness={0.55} />
        </mesh>
      </group>
    );
  }
  const top = Math.max(0.05, y - 0.03);
  return (
    <mesh position={[0.1 * scale, top / 2, 0.36 * scale]} castShadow receiveShadow>
      <boxGeometry args={[0.46, top, 0.42]} />
      <meshStandardMaterial color="#141414" roughness={0.55} />
    </mesh>
  );
}

/** Keeps the whole figure in frame whatever the panel's shape. */
function Framing({ wide, tall }: { wide: boolean; tall: number }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const aspect = size.width / size.height;
    // Reaching overhead takes about 2.2 m, so narrow panels are limited by height and not by width.
    const d = (aspect < 0.62 ? 5.2 : 4.75) * Math.max(1, tall / 165);
    camera.position.set(wide ? d * 0.5 : d * 0.4, 1.2, d * 0.9);
    // The home page has captions under the figure, so aim lower to lift it clear of them.
    camera.lookAt(0, (wide ? 0.62 : 0.98) * Math.max(1, tall / 165), 0);
    // Beside the title on wide screens, so nothing written ever covers a raised hand.
    const side = !wide && size.width > 700 ? size.width * 0.09 : 0;
    if (camera instanceof PerspectiveCamera) camera.setViewOffset(size.width, size.height, -side, 0, size.width, size.height);
    camera.updateProjectionMatrix();
  }, [camera, size.width, size.height, wide, tall]);
  return null;
}

export default function Stage({ controls = true, wide = false }: { controls?: boolean; wide?: boolean }) {
  const { garment, body, size, move, results, heat } = useLab();
  const current = results[key(size, move)];
  // Keep showing the last run while a new one is being worked out, so the stage never goes blank.
  const [shown, setShown] = useState<{ result: LabResult; garment: Garment; sex: "f" | "m" } | null>(null);
  const frame = useRef(0);
  if (current && garment && shown?.result !== current) setShown({ result: current, garment, sex: body.sex });
  const template = useTemplate(shown?.garment ?? garment!, shown?.sex ?? body.sex);
  const ready = shown && template && shown.result.vertices === template.positions.length / 3;
  const fabric = shown && getFabric(shown.garment.fabricId);

  return (
    <Canvas shadows="percentage" dpr={[1, 2]} camera={{ fov: 26, near: 0.1, far: 30 }} gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: NeutralToneMapping, toneMappingExposure: 1.02 }} aria-label="3D person testing the garment">
      <Framing wide={wide} tall={body.heightCm} />
      {/* A lookbook rig: broad key from the front left, dim fill, and a strong rim to lift the figure off the backdrop. */}
      <directionalLight position={[2, 3.2, 3.8]} intensity={3.1} color="#fff6ea" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0003} shadow-normalBias={0.02} shadow-radius={5}
        shadow-camera-left={-1.6} shadow-camera-right={1.6} shadow-camera-top={2.4} shadow-camera-bottom={-0.6} />
      <directionalLight position={[-2.6, 2.6, -2.8]} intensity={1.7} color="#fffaf0" />
      <directionalLight position={[2.2, 1.8, -3]} intensity={0.8} color="#fffaf0" />
      <Environment resolution={256} environmentIntensity={0.95}>
        <color attach="background" args={["#6b665c"]} />
        <Lightformer form="rect" intensity={3.2} position={[2.5, 3, 4]} target={[0, 1, 0]} scale={[3.5, 3.5, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[-4, 1.5, 2]} target={[0, 1, 0]} scale={[3, 4, 1]} color="#fff0c8" />
        <Lightformer form="rect" intensity={2.2} position={[-1.5, 3, -4]} target={[0, 1, 0]} scale={[4, 1.5, 1]} />
      </Environment>
      <ContactShadows position={[0, 0.002, 0]} opacity={0.5} scale={2.4} blur={1.6} far={0.35} resolution={512} />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[12, 12]} />
        <shadowMaterial opacity={0.26} />
      </mesh>
      {ready && fabric && (
        <Suspense fallback={null}>
          <Clock result={shown.result} frame={frame} />
          <Human sex={shown.sex} kind={shown.garment.kind} template={template} shape={shown.result.shape} move={shown.result.move} fps={shown.result.fps} frame={frame} />
          <Cloth template={template} result={shown.result} fabric={fabric} color={shown.garment.color} print={shown.garment.printUrl} heat={heat} frame={frame} />
          <Props3D move={shown.result.move} y={shown.result.propY} scale={shown.result.shape.scale} />
        </Suspense>
      )}
      {controls && <OrbitControls target={[0, 0.98 * Math.max(1, body.heightCm / 165), 0]} enablePan={false} minDistance={1.4} maxDistance={6} maxPolarAngle={Math.PI * 0.54} />}
    </Canvas>
  );
}
