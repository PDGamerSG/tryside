"use client";
import { useEffect, useRef, useState } from "react";
import type { BodyMeasurements, Zone } from "@/contracts";
import clsx from "clsx";
import { SAMPLE_BODIES } from "@/lab/defaults";
import { useLab } from "@/lab/store";

const FIELDS: { id: "height" | Zone; label: string; f: [number, number]; m: [number, number] }[] = [
  { id: "height", label: "Height", f: [145, 190], m: [155, 205] },
  { id: "bust", label: "Chest", f: [76, 130], m: [82, 135] },
  { id: "waist", label: "Waist", f: [58, 115], m: [66, 125] },
  { id: "hip", label: "Hip", f: [82, 135], m: [84, 130] },
];
const IN = 2.54;

export function Measurements() {
  const { body, mine, setBody } = useLab();
  const [draft, setDraft] = useState(body);
  const [seen, setSeen] = useState(body);
  if (seen !== body) { setSeen(body); setDraft(body); }
  const [inches, setInches] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const change = (id: "height" | Zone, cm: number) => {
    const next: BodyMeasurements = id === "height" ? { ...draft, heightCm: cm } : { ...draft, girths: { ...draft.girths, [id]: cm } };
    setDraft(next);
    clearTimeout(timer.current);
    // A full test takes seconds, so wait until the slider rests.
    timer.current = setTimeout(() => setBody(next), 450);
  };

  return (
    <section aria-labelledby="body-h">
      <div className="flex items-baseline justify-between gap-4">
        <h2 id="body-h" className="text-xl sm:text-2xl">Your measurements</h2>
        <button onClick={() => setInches(!inches)} className="link -m-2 p-2 text-[0.95rem]">{inches ? "Use centimetres" : "Use inches"}</button>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-4">
        {FIELDS.map((x) => {
          const cm = x.id === "height" ? draft.heightCm : draft.girths[x.id] ?? 0;
          const [lo, hi] = x[draft.sex];
          return (
            <label key={x.id} className="block">
              <span className="flex items-baseline justify-between gap-4">
                <span className="text-[0.95rem] text-quiet">{x.label}</span>
                <span className="text-lg font-semibold">{inches ? (cm / IN).toFixed(1) : Math.round(cm)} <span className="text-sm font-medium text-quiet">{inches ? "in" : "cm"}</span></span>
              </span>
              <input type="range" min={lo} max={hi} step={1} value={cm} onChange={(e) => change(x.id, Number(e.target.value))} className="rule-slider" />
            </label>
          );
        })}
      </div>
      <div role="group" aria-label="Sample bodies" className="mt-5">
        <p className="text-[0.95rem] text-quiet">No tape measure? Try one of these.</p>
        <div className="mt-2 grid grid-cols-4 gap-1.5">
          {SAMPLE_BODIES[body.sex].map((b) => {
            const on = !mine && b.heightCm === body.heightCm && b.girths.hip === body.girths.hip;
            return (
              <button key={b.heightCm} aria-pressed={on} onClick={() => { clearTimeout(timer.current); setBody(b, false); }} className={clsx("min-h-13 rounded-sm px-1 text-[0.85rem] font-semibold leading-tight", on ? "bg-ink text-paper" : "bg-mist hover:bg-rule")}>
                {inches ? `${Math.round(b.heightCm / IN)} in` : `${b.heightCm} cm`}<br /><span className="font-medium">hip {inches ? Math.round((b.girths.hip ?? 0) / IN) : b.girths.hip}</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}
