"use client";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { NeutralToneMapping, PerspectiveCamera, type Vector3 } from "three";
import type { Garment, GarmentTemplate, Move } from "@/contracts";
import { getFabric } from "@/fit/fabrics";
import { asset } from "@/lib/asset";
import { templatePath } from "@/lib/catalog";
import { key, useLab } from "@/lab/store";
import { SEAT, type LabResult } from "@/lab/protocol";
import { Backdrop, BACKDROPS, useBackdrop } from "./backdrop";
import { Cloth } from "./cloth";
import { FOV, besideTitle, frameFigure } from "./framing";
import { Human } from "./human";
import { Seat } from "./seat";

function useTemplate(garment: Garment, sex: "f" | "m") {
  const url = asset(templatePath(garment, sex));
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

/** Reports once the person and the clothes have really been drawn, not just loaded. */
function Drawn({ tell }: { tell: () => void }) {
  const frames = useRef(0);
  useFrame(() => { if (++frames.current === 2) tell(); });
  return null;
}

function Props3D({ move, y, scale }: { move: Move; y: number | null; scale: number }) {
  if (y === null) return null;
  if (move === "sit") {
    return <Seat top={Math.max(0.1, y - 0.004)} z={-SEAT.back * scale} />;
  }
  const top = Math.max(0.05, y - 0.03);
  return (
    <mesh position={[0.1 * scale, top / 2, 0.3 * scale]} castShadow receiveShadow>
      <boxGeometry args={[0.42, top, 0.32]} />
      <meshStandardMaterial color="#141414" roughness={0.55} />
    </mesh>
  );
}

/** From this window width the title lies over the panel. Below it, the title has its own row. */
const TITLE_OVER_PANEL = 1024;

/** Keeps the whole figure in frame whatever the panel's shape. */
function Framing({ wide, tall }: { wide: boolean; tall: number }) {
  const camera = useThree((s) => s.camera), { width, height } = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void } | null;
  useEffect(() => {
    const shift = wide || window.innerWidth < TITLE_OVER_PANEL ? 0 : besideTitle(width, height);
    if (wide) {
      // The home page has captions under the figure, so aim lower to lift it clear of them.
      const d = (width / height < 0.62 ? 5.2 : 4.75) * Math.max(1, tall / 165);
      // Seen well from the side, so sitting reads at a glance. She faces the headline, and the near leg covers the crease behind the far knee.
      const z = -0.16 * (tall / 165);
      camera.position.set(d * 0.89, 1.2, z + d * 0.515);
      camera.lookAt(0, 0.62 * Math.max(1, tall / 165), z);
    } else {
      const { position, target } = frameFigure(width / height, tall, shift);
      camera.position.set(...position);
      camera.lookAt(...target);
      controls?.target.set(...target);
      controls?.update();
    }
    if (camera instanceof PerspectiveCamera) camera.setViewOffset(width, height, -shift * width, 0, width, height);
    camera.updateProjectionMatrix();
  }, [camera, controls, width, height, wide, tall]);
  return null;
}

/**
 * The panel fills a phone's width, so it must not hold the page still: a swipe up or down scrolls,
 * a sideways drag turns the person, a pinch zooms. With a mouse, the wheel zooms only with Ctrl or Cmd.
 */
function LetPageScroll() {
  const el = useThree((s) => (s.controls as unknown as { domElement: HTMLElement | null } | null)?.domElement);
  useEffect(() => {
    if (!el) return;
    // The controls set this to "none" when they connect.
    el.style.touchAction = "pan-y";
    const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) e.stopImmediatePropagation(); };
    el.addEventListener("wheel", wheel, { capture: true, passive: true });
    return () => el.removeEventListener("wheel", wheel, { capture: true });
  }, [el]);
  return null;
}

export default function Stage({ controls = true, wide = false, onDrawn }: { controls?: boolean; wide?: boolean; onDrawn?: () => void }) {
  const { garment, body, size, move, results, heat } = useLab();
  const chosen = useBackdrop((b) => b.id), backdrop = wide ? "plain" : chosen;
  const current = results[key(size, move)];
  // Keep showing the last run while a new one is being worked out, so the stage never goes blank.
  const [shown, setShown] = useState<{ result: LabResult; garment: Garment; sex: "f" | "m" } | null>(null);
  const frame = useRef(0);
  if (current && garment && shown?.result !== current) setShown({ result: current, garment, sex: body.sex });
  const template = useTemplate(shown?.garment ?? garment!, shown?.sex ?? body.sex);
  const ready = shown && template && shown.result.vertices === template.positions.length / 3;
  const fabric = shown && getFabric(shown.garment.fabricId);

  return (
    <Canvas shadows="percentage" dpr={[1, 2]} camera={{ fov: FOV, near: 0.1, far: 30 }} gl={{ antialias: true, preserveDrawingBuffer: true, toneMapping: NeutralToneMapping, toneMappingExposure: 1.02 }} aria-label="3D person testing the garment">
      <Framing wide={wide} tall={body.heightCm} />
      {/* A lookbook rig: the key comes from well beside the camera, so folds cast shade. A strong rim lifts the figure off the backdrop.
          On the home page that shadow would be cut off at the edge of the canvas, so there the key stays by the camera. */}
      <directionalLight position={wide ? [3.7, 3.2, 2.2] : [-2, 3.5, 3]} intensity={3.2} color="#fff6ea" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0003} shadow-normalBias={0.02} shadow-radius={5}
        shadow-camera-left={-1.6} shadow-camera-right={1.6} shadow-camera-top={2.4} shadow-camera-bottom={-0.6} />
      <directionalLight position={[-2.6, 2.6, -2.8]} intensity={1.7} color="#fffaf0" />
      <directionalLight position={[2.2, 1.8, -3]} intensity={0.8} color="#fffaf0" />
      {BACKDROPS[backdrop].files ? <Suspense fallback={null}><Backdrop id={backdrop} /></Suspense> : <Environment resolution={256} environmentIntensity={0.95}>
        <color attach="background" args={["#6b665c"]} />
        <Lightformer form="rect" intensity={3.2} position={[2.5, 3, 4]} target={[0, 1, 0]} scale={[3.5, 3.5, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[-4, 1.5, 2]} target={[0, 1, 0]} scale={[3, 4, 1]} color="#fff0c8" />
        <Lightformer form="rect" intensity={2.2} position={[-1.5, 3, -4]} target={[0, 1, 0]} scale={[4, 1.5, 1]} />
      </Environment>}
      <ContactShadows position={[0, 0.002, 0]} opacity={0.5} scale={2.4} blur={1.6} far={0.35} resolution={512} />
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[12, 12]} />
        <shadowMaterial opacity={0.26} />
      </mesh>
      {ready && fabric && (
        <Suspense fallback={null}>
          <Clock result={shown.result} frame={frame} />
          {onDrawn && <Drawn tell={onDrawn} />}
          <Human sex={shown.sex} kind={shown.garment.kind} template={template} shape={shown.result.shape} turns={shown.result.turns} move={shown.result.move} fps={shown.result.fps} frame={frame} />
          <Cloth template={template} result={shown.result} fabric={fabric} color={shown.garment.color} print={shown.garment.printUrl} heat={heat} frame={frame} />
          <Props3D move={shown.result.move} y={shown.result.propY} scale={shown.result.shape.scale} />
        </Suspense>
      )}
      {controls && <OrbitControls makeDefault enablePan={false} minDistance={1.4} maxDistance={6} maxPolarAngle={Math.PI * 0.54} />}
      {controls && <LetPageScroll />}
    </Canvas>
  );
}
