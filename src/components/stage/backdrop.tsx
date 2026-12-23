"use client";
import { Environment } from "@react-three/drei";
import clsx from "clsx";
import { create } from "zustand";

/** Studio environments from Poly Haven (CC0). They light the figure and, softly out of focus, stand behind it. */
export const BACKDROPS = {
  plain: { label: "Plain", file: null, turn: 0, light: 0.62, back: 1, blur: 0 },
  studio: { label: "Studio", file: "/backdrops/white-studio.hdr", turn: 0, light: 0.85, back: 1.85, blur: 0.25 },
  softbox: { label: "Softbox", file: "/backdrops/softbox-studio.hdr", turn: 0, light: 0.7, back: 1.1, blur: 0.2 },
  loft: { label: "Loft", file: "/backdrops/sunny-loft.hdr", turn: 2.5, light: 0.75, back: 1.1, blur: 0.14 },
} as const;
export type BackdropId = keyof typeof BACKDROPS;

export const useBackdrop = create<{ id: BackdropId; pick: (id: BackdropId) => void }>((set) => ({ id: "studio", pick: (id) => set({ id }) }));

/** Put inside the Canvas. Renders nothing for the plain page colour, so the caller keeps its own light rig there. */
export function Backdrop({ id }: { id: BackdropId }) {
  const b = BACKDROPS[id];
  if (!b.file) return null;
  return (
    <Environment key={id} files={b.file} background environmentIntensity={b.light} backgroundIntensity={b.back} backgroundBlurriness={b.blur}
      environmentRotation={[0, b.turn, 0]} backgroundRotation={[0, b.turn, 0]} />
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
