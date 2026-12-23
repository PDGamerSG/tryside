"use client";
import { useEffect, useRef, useState } from "react";
import type { Garment } from "@/contracts";
import type { TryOnView } from "@/server/tryon";
import { create } from "zustand";
import { useLab } from "@/lab/store";

type Phase =
  | { at: "idle" }
  | { at: "working"; note: string; since: number }
  | { at: "done"; view: TryOnView }
  | { at: "failed"; message: string };

/** One photo serves every garment in the visit, so it is uploaded only once. */
const usePhoto = create<{ photo: { id: string } | null; consent: boolean }>(() => ({ photo: null, consent: false }));

const clock = () => performance.now();

interface Fail { error?: string }

/** Shrinks the photo in the browser. Re-encoding also drops location data stored by the camera. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * scale);
  c.height = Math.round(bitmap.height * scale);
  c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
  return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("This photo could not be read."))), "image/jpeg", 0.9));
}

async function call<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = (await r.json().catch(() => ({}))) as T & Fail;
  if (!r.ok) throw new Error(body.error ?? "Something went wrong. Try again.");
  return body;
}

const VERDICT = {
  match: "Colour matches the product photo",
  close: "Colour is close to the product photo",
  off: "Colour differs from the product photo",
  "cannot-tell": "Colour could not be checked",
} as const;

export function TryOn() {
  const garment = useLab((s) => s.garment);
  // A new garment starts clean, and unmounting drops any answer still on its way.
  return garment ? <TryOnFor key={garment.id} garment={garment} /> : null;
}

function TryOnFor({ garment }: { garment: Garment }) {
  const [on, setOn] = useState<boolean | null>(null);
  const { photo, consent } = usePhoto();
  const setPhoto = (photo: { id: string }) => usePhoto.setState({ photo });
  const setConsent = (consent: boolean) => usePhoto.setState({ consent });
  const [phase, setPhase] = useState<Phase>({ at: "idle" });
  const [seconds, setSeconds] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const live = useRef(0);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then((s) => setOn(s.tryon.state === "ready")).catch(() => setOn(false));
  }, []);
  useEffect(() => () => { live.current = -1; }, []);
  const since = phase.at === "working" ? phase.since : 0;
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setSeconds((clock() - since) / 1000), 250);
    return () => clearInterval(t);
  }, [since]);

  const choose = async (file: File) => {
    const mine = ++live.current;
    setPhase({ at: "working", note: "Checking your photo", since: clock() });
    try {
      const small = await shrink(file);
      const form = new FormData();
      form.set("photo", small, "photo.jpg");
      form.set("consent", "true");
      form.set("adult", "true");
      form.set("garmentId", garment.id);
      const { photoId } = await call<{ photoId: string }>("/api/photo", { method: "POST", body: form });
      if (mine !== live.current) return;
      setPhoto({ id: photoId });
      setPhase({ at: "idle" });
      await start(photoId);
    } catch (e) {
      if (mine === live.current) setPhase({ at: "failed", message: (e as Error).message });
    }
  };

  const start = async (photoId: string) => {
    const mine = ++live.current;
    setPhase({ at: "working", note: "Putting it on you", since: clock() });
    try {
      let view = await call<TryOnView>("/api/tryon", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ consent: true, adult: true, photoId, garmentId: garment.id, requestId: crypto.randomUUID() }),
      });
      const id = view.id;
      while (mine === live.current && (view.status === "pending" || view.verifyStatus === "running" || view.verifyStatus === "waiting")) {
        if (view.status === "failed") break;
        if (view.status === "success") setPhase({ at: "done", view });
        view = await call<TryOnView>(`/api/tryon/${id}?wait=20`);
        if (view.status === "success" && view.verifyStatus !== "running" && view.verifyStatus !== "waiting") break;
      }
      if (mine !== live.current) return;
      setPhase(view.status === "success" ? { at: "done", view } : { at: "failed", message: view.message ?? "The picture could not be made. No credit was used." });
    } catch (e) {
      if (mine === live.current) setPhase({ at: "failed", message: (e as Error).message });
    }
  };

  return (
    <section aria-labelledby="you-h">
      <h2 id="you-h" className="text-xl">See it on you</h2>
      {on === false && <p className="mt-3 rounded-xl bg-chalk p-4 text-quiet">Photo try-on is switched off on this server. The movement test above still works.</p>}
      {on !== false && phase.at !== "done" && (
        <div className="mt-3 space-y-4">
          <p className="text-quiet">Add a full-length photo. Clothsy AI puts this garment on you, usually in under 30 seconds.</p>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-black" />
            <span>I am 18 or over, this is a photo of me, and I agree to it being sent to Clothsy AI to make this picture. <a href="/privacy" className="underline underline-offset-4">How photos are used</a></span>
          </label>
          <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
          <div className="flex flex-wrap gap-3">
            {photo && <button className="btn btn-ink" disabled={!consent || phase.at === "working"} onClick={() => start(photo.id)}>Try this one on me</button>}
            <button className={photo ? "btn btn-line" : "btn btn-ink"} disabled={!consent || on === null || phase.at === "working"} onClick={() => input.current?.click()}>{photo ? "Use another photo" : "Choose a photo"}</button>
          </div>
          <div aria-live="polite">
            {phase.at === "working" && <p className="font-semibold">{phase.note}, {Math.floor(seconds)} s. The movement test keeps running meanwhile.</p>}
            {phase.at === "failed" && <p className="font-semibold text-fail">{phase.message}</p>}
          </div>
        </div>
      )}
      {phase.at === "done" && phase.view.resultUrl && (
        <figure className="mt-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, and optimising would strip the AI label in the file */}
          <img src={phase.view.resultUrl} alt={`AI-generated preview of you wearing the ${garment.title}`} className="w-full rounded-xl bg-chalk" />
          <figcaption className="mt-2 text-quiet">
            {phase.view.testServer ? "Test server picture, not a real try-on." : "AI-generated try-on by Clothsy AI. Real fit, colour and drape may differ."}
            {phase.view.timings?.finishedMs && ` Ready in ${(phase.view.timings.finishedMs / 1000).toFixed(1)} s.`}
            {phase.view.verify && ` ${VERDICT[phase.view.verify.verdict]}${phase.view.verify.colour.deltaE00 !== null ? ` (difference ${phase.view.verify.colour.deltaE00.toFixed(1)})` : ""}.`}
          </figcaption>
          <button className="btn btn-line mt-3" onClick={() => setPhase({ at: "idle" })}>Try again</button>
        </figure>
      )}
    </section>
  );
}
