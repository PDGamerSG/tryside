"use client";
import { Environment } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import clsx from "clsx";
import { create } from "zustand";
import { HOME_ANGLE } from "./framing";

/** The two pictures and settings that tools/backdrops/pack.mts makes from one .hdr, at about a twentieth of its size. */
const packed = (name: string) => [`/backdrops/${name}.webp`, `/backdrops/${name}-gain.webp`, `/backdrops/${name}.json`];

/**
 * Studio environments from Poly Haven (CC0). They light the figure and, softly out of focus, stand behind it.
 * `turn` aims the light and `view` picks the part of the picture behind the figure, both in radians.
 */
export const BACKDROPS = {
  plain: { label: "Plain", files: null, turn: 0, view: 0, light: 0.62, back: 1, blur: 0 },
  studio: { label: "Studio", files: packed("white-studio"), turn: 0, view: 0, light: 0.55, back: 1.85, blur: 0.25 },
  softbox: { label: "Softbox", files: packed("softbox-studio"), turn: 0, view: 0, light: 0.4, back: 1.1, blur: 0.2 },
  loft: { label: "Loft", files: packed("sunny-loft"), turn: 2.5, view: 1.58, light: 0.75, back: 2.4, blur: 0.05 },
} as const;
export type BackdropId = keyof typeof BACKDROPS;

export const useBackdrop = create<{ id: BackdropId; pick: (id: BackdropId) => void }>((set) => ({ id: "studio", pick: (id) => set({ id }) }));

/** Put inside the Canvas. Renders nothing for the plain page colour, so the caller keeps its own light rig there. */
export function Backdrop({ id }: { id: BackdropId }) {
  const b = BACKDROPS[id];
  // Each picture has one good side, and the far side of a studio is a dark room. So the picture turns
  // with the camera and the same part always stands behind the figure. The light it gives stays put.
  useFrame(({ camera, scene }) => {
    scene.backgroundRotation.set(0, b.view + Math.atan2(camera.position.x, camera.position.z) - HOME_ANGLE, 0);
  });
  if (!b.files) return null;
  return (
    <Environment key={id} files={b.files} background environmentIntensity={b.light} backgroundIntensity={b.back} backgroundBlurriness={b.blur}
      environmentRotation={[0, b.turn, 0]} backgroundRotation={[0, b.view, 0]} />
  );
}

export function BackdropPicker() {
  const { id, pick } = useBackdrop();
  return (
    <div role="group" aria-label="Background" className="flex rounded-full bg-black/10 p-1">
      {(Object.keys(BACKDROPS) as BackdropId[]).map((k) => (
        <button key={k} aria-pressed={k === id} onClick={() => pick(k)}
          className={clsx("min-h-10 rounded-full px-3 text-[0.95rem] font-semibold transition-colors", k === id ? "bg-ink text-paper" : "hover:bg-black/8")}>{BACKDROPS[k].label}</button>
      ))}
    </div>
  );
}
