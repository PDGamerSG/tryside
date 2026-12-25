"use client";
import { ContactShadows, Environment, Lightformer, OrbitControls } from "@react-three/drei";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { lazy, Suspense, useEffect, useRef, useState, type RefObject } from "react";
import { type Group, NeutralToneMapping, PerspectiveCamera, Vector3 } from "three";
import { key, useLab } from "@/lab/store";
import type { Move } from "@/contracts";
import type { LabResult } from "@/lab/protocol";
import { Figure, type Shown } from "./figure";
import { FOV, HOME_ANGLE, closeUp } from "./framing";

const Effects = lazy(() => import("./effects"));

/** Metres between two bodies that are compared. A stool or a step beside one must not hide the other. */
const APART: Record<Move, number> = { walk: 0.92, sit: 1.06, reach: 0.92, bend: 1.1, climb: 1.12 };

/** Advances the shared frame. Slow motion plays the seconds around the worst moment. */
function Clock({ result, frame }: { result: LabResult; frame: RefObject<number> }) {
  const wrote = useRef(-1);
  useFrame((_, dt) => {
    const s = useLab.getState();
    // Someone else moved it: a new move starts at its beginning, and a dragged trace goes where it was put.
    if (!s.playing || s.frame !== wrote.current) { frame.current = Math.min(s.frame, result.frames - 1); wrote.current = s.frame; if (!s.playing) return; }
    const last = result.frames - 1;
    let f = frame.current + Math.min(dt, 0.1) * result.fps * (s.slow ? 0.22 : 1);
    if (s.slow) {
      const from = Math.max(0, result.summary.worstFrame - 16), to = Math.min(last, result.summary.worstFrame + 16);
      if (f > to || f < from) f = from;
    } else if (f > last) f = 0;
    frame.current = f;
    if (Math.abs(f - s.frame) > 0.45) { wrote.current = f; s.set({ frame: f }); }
  });
  return null;
}

/** Reports once the figures have really been drawn, not just loaded. */
function Drawn({ tell }: { tell: () => void }) {
  const frames = useRef(0);
  useFrame(() => { if (++frames.current === 2) tell(); });
  return null;
}

type Controls = EventTarget & { target: Vector3; update: () => void; addEventListener: (n: string, f: () => void) => void; removeEventListener: (n: string, f: () => void) => void };
/** How far above the aim the camera stands, radians. */
const ABOVE = 0.07;

/**
 * Keeps the figures as large as the panel allows. The camera follows a body that sits down or bends,
 * so the garment fills the view through the whole move. Turning or zooming by hand adds to that: the
 * view keeps the visitor's angle and closeness, and still follows, until the next move.
 */
function Follow({ result, bodies, tall, room, frame }: { result: LabResult; bodies: number; tall: number; room: Room; frame: RefObject<number> }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera, { width, height } = useThree((s) => s.size);
  const controls = useThree((s) => s.controls) as unknown as Controls | null;
  const start = useRef(true), aim = useRef(new Vector3(0, 0.9, 0)), away = useRef(5);
  const turn = useRef(0), above = useRef(ABOVE), zoom = useRef(1), byHand = useRef(false);
  const turned = useLab((l) => l.turned), angle = room.turn + (controls ? LOOK[result.move] : 0) + (turned * Math.PI) / 4;
  useEffect(() => { byHand.current = false; zoom.current = 1; above.current = ABOVE; }, [result.move, bodies, turned]);
  useEffect(() => { start.current = true; }, [width, height, tall]);
  useEffect(() => {
    if (!controls) return;
    let held = false;
    const from = new Vector3();
    const begin = () => { held = true; }, end = () => { held = false; };
    const change = () => {
      if (!held) return;
      from.copy(camera.position).sub(controls.target);
      const far = from.length(), now = Math.atan2(from.x, from.z), high = Math.asin(from.y / far);
      // A tap or the start of a page scroll moves nothing, and must not take the view over.
      if (Math.abs(now - turn.current) + Math.abs(high - above.current) < 0.02 && Math.abs(far / (away.current * zoom.current) - 1) < 0.02) return;
      byHand.current = true;
      turn.current = now; above.current = high; zoom.current = far / away.current;
    };
    controls.addEventListener("start", begin);
    controls.addEventListener("end", end);
    controls.addEventListener("change", change);
    return () => { controls.removeEventListener("start", begin); controls.removeEventListener("end", end); controls.removeEventListener("change", change); };
  }, [controls, camera]);
  useFrame((_, dt) => {
    const want = closeUp({ aspect: width / height, move: result.move, at: frame.current / (result.frames - 1), tall: tall / 100, wide: (bodies - 1) * APART[result.move], room });
    const ease = start.current ? 1 : 1 - Math.exp(-dt * (want.distance > away.current ? 9 : 3));
    if (!byHand.current) {
      // The short way round, from wherever the view is now.
      const gap = Math.atan2(Math.sin(angle - turn.current), Math.cos(angle - turn.current));
      turn.current += gap * (start.current ? 1 : 1 - Math.exp(-dt * 4));
    }
    start.current = false;
    aim.current.x += (want.x - aim.current.x) * ease;
    aim.current.y += (want.y - aim.current.y) * ease;
    away.current += (want.distance - away.current) * ease;
    const far = away.current * zoom.current, flat = Math.cos(above.current) * far;
    camera.position.set(aim.current.x + Math.sin(turn.current) * flat, aim.current.y + Math.sin(above.current) * far, Math.cos(turn.current) * flat);
    if (controls) { controls.target.copy(aim.current); controls.update(); }
    else camera.lookAt(aim.current);
  });
  useEffect(() => {
    // Moves the picture sideways without turning the camera, to clear whatever lies over the panel.
    camera.setViewOffset(width, height, -((room.left - room.right) / 2) * width, -((room.top - room.bottom) / 2) * height, width, height);
    camera.updateProjectionMatrix();
  }, [camera, width, height, room]);
  return null;
}

/**
 * One big soft key from the side, so folds cast shade, and a cool rim that lifts the figure off the wall.
 * The lamps go round with the camera, as if the figure stood on a turntable, so its back is lit as well as its front.
 */
function Lights({ home }: { home: number }) {
  const rig = useRef<Group>(null);
  useFrame(({ camera, controls }) => {
    const at = (controls as unknown as { target: Vector3 } | null)?.target;
    if (rig.current) rig.current.rotation.y = Math.atan2(camera.position.x - (at?.x ?? 0), camera.position.z - (at?.z ?? 0)) - home;
  });
  return (
    <group ref={rig}>
      <directionalLight position={[-2.6, 3.4, 2.6]} intensity={3.5} color="#fff4e2" castShadow shadow-mapSize={[2048, 2048]} shadow-bias={-0.0004} shadow-radius={7} shadow-blurSamples={16}
        shadow-camera-left={-2.2} shadow-camera-right={2.2} shadow-camera-top={2.4} shadow-camera-bottom={-1} />
      <directionalLight position={[2.8, 2.4, -2.6]} intensity={2.2} color="#dcecff" />
    </group>
  );
}

/** Extra turn that shows a move from its clearest side: a climb needs both feet and the step in view. */
const LOOK: Record<Move, number> = { walk: 0, sit: 0.45, reach: 0, bend: 0.45, climb: 0.62 };

/** Keeps a label under each body, wherever the camera puts it. Two labels never touch, and none leaves the panel. */
function Labels({ places, labels, move }: { places: [number, number][]; move: Move; labels: RefObject<(HTMLElement | null)[]> }) {
  const spot = useRef(new Vector3());
  useFrame(({ camera, size }) => {
    const all = places.map(([x, z], i) => {
      const el = labels.current[i];
      // The middle of what the body takes up: a sitter reaches back over the stool, a climber forward over the step.
      spot.current.set(x, 0, z + (move === "climb" ? 0.22 : -0.2)).project(camera);
      return { el, x: ((spot.current.x + 1) / 2) * size.width, half: (el?.offsetWidth ?? 0) / 2 };
    });
    // Seen from behind, the first body stands on the right.
    const [a, b] = [...all].sort((p, q) => p.x - q.x);
    if (b) {
      const short = (a.half + b.half + 20 - (b.x - a.x)) / 2;
      if (short > 0) { a.x -= short; b.x += short; }
    }
    for (const l of all) if (l.el) l.el.style.left = `${Math.min(size.width - l.half - 12, Math.max(l.half + 12, l.x))}px`;
  });
  return null;
}

/** Shares of the panel that words and controls cover, and the angle to start from. */
export interface Room { left: number; right: number; top: number; bottom: number; turn: number }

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

const ALL: Room = { left: 0, right: 0, top: 0, bottom: 0, turn: HOME_ANGLE };

interface Props {
  /** The garment this view belongs to. Until its test has begun, the store may still hold another page's. */
  of?: string;
  controls?: boolean; room?: Room; labels?: RefObject<(HTMLElement | null)[]>; onDrawn?: () => void;
}

export default function Stage({ of, controls = true, room = ALL, labels, onDrawn }: Props) {
  const { garment, body, size, against, move, results, marks, person, finish, empty } = useLab();
  const sizes = against && against !== size ? [size, against] : [size];
  const current = sizes.map((s) => results[key(s, move)]);
  // Keep showing the last run while a new one is being worked out, so the stage never goes blank.
  const [shown, setShown] = useState<Shown[]>([]);
  const frame = useRef(useLab.getState().frame);
  if (garment && (!of || garment.id === of) && current.every(Boolean) && (shown.length !== current.length || shown.some((s, i) => s.result !== current[i])))
    setShown(current.map((result) => ({ result, garment, sex: body.sex })));
  // Fine shading needs a real graphics card. Phones keep their battery instead.
  const [fine] = useState(() => window.matchMedia("(pointer: fine) and (min-width: 900px)").matches);

  // Side by side as this move's camera sees them, so neither stands nearer.
  const pose = shown[0]?.result.move ?? "walk", facing = room.turn + (controls ? LOOK[pose] : 0);
  const places = shown.map((_, i): [number, number] => { const x = (i - (shown.length - 1) / 2) * APART[pose]; return [x * Math.cos(facing), -x * Math.sin(facing)]; });
  return (
    <Canvas shadows="variance" dpr={[1, 2]} camera={{ fov: FOV, near: 0.1, far: 30 }} gl={{ antialias: !fine, alpha: true, preserveDrawingBuffer: true, toneMapping: NeutralToneMapping, toneMappingExposure: 1.04 }} role="img" aria-label={garment ? `${garment.title}, size ${sizes.join(" and size ")}, on a test dummy` : "Test dummy"}>
      <Lights home={room.turn} />
      <Environment resolution={256} environmentIntensity={0.62}>
        <color attach="background" args={["#5f7f9c"]} />
        <Lightformer form="rect" intensity={3.4} position={[-3, 3, 3.5]} target={[0, 1, 0]} scale={[3.5, 3.5, 1]} color="#fff6ea" />
        <Lightformer form="rect" intensity={1} position={[4, 1.5, 2]} target={[0, 1, 0]} scale={[2, 4, 1]} />
        <Lightformer form="rect" intensity={2.4} position={[1.5, 3, -4]} target={[0, 1, 0]} scale={[4, 1.2, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[0, -2, 0]} target={[0, 1, 0]} scale={[6, 6, 1]} color="#bcd4e6" />
      </Environment>
      {!empty && <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[14, 14]} />
        <shadowMaterial color="#0d1a3a" opacity={0.34} />
      </mesh>}
      {!empty && <ContactShadows position={[0, 0.002, 0]} opacity={0.62} scale={3.4} blur={1.5} far={0.3} resolution={512} color="#0d1a3a" />}
      {shown.map((s, i) => (
        <Figure key={i} shown={s} frame={frame} marks={marks} person={person} empty={empty} finish={finish} at={places[i]}>
          {i === 0 && <Clock result={s.result} frame={frame} />}
          {i === 0 && <Follow result={s.result} bodies={shown.length} tall={body.heightCm} room={room} frame={frame} />}
          {i === 0 && labels && <Labels places={places} labels={labels} move={pose} />}
          {i === 0 && onDrawn && <Drawn tell={onDrawn} />}
        </Figure>
      ))}
      {controls && <OrbitControls makeDefault enablePan={false} minDistance={1} maxDistance={16} maxPolarAngle={Math.PI * 0.54} />}
      {controls && <LetPageScroll />}
      {fine && <Suspense fallback={null}><Effects /></Suspense>}
    </Canvas>
  );
}
