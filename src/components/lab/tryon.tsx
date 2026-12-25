"use client";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import type { Garment } from "@/contracts";
import type { TryOnView } from "@/server/tryon";
import { create } from "zustand";
import { useLab } from "@/lab/store";
import { call, repairing } from "@/lib/call";
import { GARMENTS } from "@/lib/catalog";
import { recorded } from "@/lib/recorded";
import { useRoomForPhoto } from "./wide";
import { NO_PHOTO, ensureOwn, sendOwn, serverId } from "@/lib/own";

type Phase =
  | { at: "idle" }
  | { at: "working"; note: string; since: number }
  | { at: "done"; view: TryOnView; tookMs: number }
  | { at: "failed"; message: string };

/** One photo serves every garment in the visit, so it is uploaded only once. */
interface Photo { id: string; file: Blob }
/** What the photo try-on is doing. The stage shows it beside the dummy, so it is shared. */
export const useLook = create<{ phase: Phase }>(() => ({ phase: { at: "idle" } }));
export const usePhoto = create<{ photo: Photo | null; consent: boolean }>(() => ({ photo: null, consent: false }));

export const clock = () => performance.now();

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

const lostGarment = (id: string) => {
  const again = () => sendOwn(id);
  return id.startsWith("own_") ? { GARMENT_NOT_FOUND: again, GARMENT_EXPIRED: again } : undefined;
};

/** Asks again after a dropped connection. A finished picture is kept as it is, without its colour check. */
async function patiently(ask: () => Promise<TryOnView>, check: () => void, last: TryOnView): Promise<TryOnView> {
  for (let tries = 0; ; tries++) {
    try { return await ask(); } catch (e) {
      check();
      if (last.status === "success") return { ...last, verifyStatus: "unavailable" };
      // fetch reports a lost connection as a TypeError. Anything else is the server's own answer.
      if (!(e instanceof TypeError) || tries >= 5) throw e;
      await new Promise((ok) => setTimeout(ok, 1000 * 2 ** tries));
      check();
    }
  }
}

/** `check` throws once the shopper has moved on, so an abandoned click neither sends a photo nor spends a credit. */
async function sendPhoto(file: Blob, garmentId: string, check: () => void) {
  await ensureOwn(garmentId);
  const { photoId } = await repairing(async () => {
    check();
    const form = new FormData();
    form.set("photo", file, "photo.jpg");
    form.set("consent", "true");
    form.set("adult", "true");
    form.set("garmentId", serverId(garmentId));
    return call<{ photoId: string }>("/api/photo", { method: "POST", body: form });
  }, { ...lostGarment(garmentId) });
  check();
  const photo = { id: photoId, file };
  usePhoto.setState({ photo });
  return photo;
}

export const COLOUR = {
  match: "Colour matches the product photo",
  close: "Colour is close to the product photo",
  off: "Colour differs from the product photo",
  "cannot-tell": "Colour could not be checked",
} as const;

export function TryOn() {
  const garment = useLab((s) => s.garment);
  // A new garment starts clean, and unmounting drops any answer still on its way.
  if (garment?.id === NO_PHOTO) return <section aria-labelledby="you-h"><h2 id="you-h" className="text-2xl">See it on you</h2><p className="mt-3 bg-mist p-4 text-quiet">There is no photo of this garment we can use, so it can&apos;t be put on yours. The movement test above still works.</p></section>;
  return garment ? <TryOnFor key={garment.id} garment={garment} /> : null;
}

function TryOnFor({ garment }: { garment: Garment }) {
  const [on, setOn] = useState<boolean | null>(null);
  const { photo, consent } = usePhoto();
  const setConsent = (consent: boolean) => usePhoto.setState({ consent });
  const phase = useLook((l) => l.phase), setPhase = (phase: Phase) => useLook.setState({ phase });
  const [seconds, setSeconds] = useState(0);
  const [worn, setWorn] = useState<Garment[]>([garment]);
  const input = useRef<HTMLInputElement>(null), beside = useRoomForPhoto(), result = useRef<HTMLHeadingElement>(null);
  const live = useRef(0), example = recorded(garment.id);

  useEffect(() => {
    fetch("/api/status").then((r) => r.json()).then((s) => setOn(s.tryon.state === "ready")).catch(() => setOn(false));
  }, []);
  useEffect(() => { useLook.setState({ phase: { at: "idle" } }); return () => { live.current = -1; useLook.setState({ phase: { at: "idle" } }); }; }, []);
  // Our own product picture can go ahead of the click. The shopper's photo never does.
  useEffect(() => {
    if (on && !garment.id.startsWith("own_")) fetch("/api/garment/ready", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ garmentId: garment.id }) }).catch(() => {});
  }, [on, garment.id]);
  // The button that was pressed has gone, so the keyboard's place moves to the result. Not on a mouse click elsewhere.
  useEffect(() => { if (phase.at === "done" && document.activeElement === document.body) result.current?.focus({ preventScroll: true }); }, [phase.at]);
  const since = phase.at === "working" ? phase.since : 0;
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setSeconds((clock() - since) / 1000), 250);
    return () => clearInterval(t);
  }, [since]);

  /** Starts a new action. Anything begun earlier is dropped at its next step. */
  const begin = () => {
    const mine = ++live.current;
    return () => { if (mine !== live.current) throw new Error("Dropped"); };
  };
  const failed = (check: () => void, e: unknown) => {
    try { check(); } catch { return; }
    setPhase({ at: "failed", message: (e as Error).message });
  };

  const choose = async (file: File) => {
    const check = begin(), chosen = clock();
    setPhase({ at: "working", note: "Checking your photo", since: chosen });
    try {
      const photo = await sendPhoto(await shrink(file), garment.id, check);
      await start(photo, chosen);
    } catch (e) {
      failed(check, e);
    }
  };

  /** `since` is when the shopper acted. The time shown covers the whole wait, sending the photo included. */
  const start = (photo: Photo, since?: number) => {
    let now = photo;
    return follow("/api/tryon", () => ({ photoId: now.id, garmentId: serverId(garment.id) }), "Putting it on you", undefined,
      async (check) => { now = await sendPhoto(photo.file, garment.id, check); }, since);
  };
  // Clothsy wears one garment at a time, so an outfit is the next garment over the finished picture.
  const addPiece = (tryonId: string, piece: Garment) => follow("/api/outfit", () => ({ tryonId, garmentId: piece.id }), `Adding the ${piece.title.toLowerCase()}`, piece);

  const follow = async (url: string, what: () => Record<string, string>, note: string, piece?: Garment, resend?: (check: () => void) => Promise<void>, since = clock()) => {
    const check = begin();
    // One id for the whole click: asking again after a repair must not cost a second credit.
    const clicked = since, requestId = crypto.randomUUID();
    let tookMs = 0;
    setPhase({ at: "working", note, since: clicked });
    try {
      let view = await repairing(async () => {
        check();
        return call<TryOnView>(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ consent: true, adult: true, ...what(), requestId }),
        });
      }, { ...(resend && { PHOTO_EXPIRED: () => resend(check) }), ...lostGarment(garment.id) });
      check();
      setWorn((w) => (piece ? [...w, piece] : [garment]));
      const id = view.id;
      while (view.status === "pending" || view.verifyStatus === "running" || view.verifyStatus === "waiting") {
        if (view.status === "failed") break;
        if (view.status === "success") setPhase({ at: "done", view, tookMs: (tookMs ||= clock() - clicked) });
        // The picture is paid for. A lost connection must not throw it away, or ask for it a second time.
        view = await patiently(() => call<TryOnView>(`/api/tryon/${id}?wait=20`), check, view);
        check();
        if (view.status === "success" && view.verifyStatus !== "running" && view.verifyStatus !== "waiting") break;
      }
      setPhase(view.status === "success" ? { at: "done", view, tookMs: tookMs || clock() - clicked } : { at: "failed", message: view.message ?? "The picture could not be made. No credit was used." });
    } catch (e) {
      failed(check, e);
    }
  };

  const has = (kinds: Garment["kind"][]) => worn.some((g) => kinds.includes(g.kind));
  const goesWith = has(["dress"]) || (has(["trousers"]) && has(["tee", "shirt"])) ? [] : GARMENTS.filter((g) =>
    (garment.sex === "unisex" || g.sex === garment.sex) && (has(["trousers"]) ? g.kind === "tee" || g.kind === "shirt" : g.kind === "trousers"));

  return (
    <section aria-labelledby="you-h">
      <h2 id="you-h" ref={result} tabIndex={-1} className="text-2xl outline-none">See it on you</h2>
      <p className="sr-only" role="status">{phase.at === "done" ? "Your picture is ready." : phase.at === "working" ? phase.note : ""}</p>
      {example && phase.at !== "done" && (
        <figure className="mt-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- optimising would strip the AI label in the file */}
          <img src={example.src} width={example.width} height={example.height} loading="lazy" alt={`AI-generated picture of someone wearing the ${garment.title}`} className="max-h-[34rem] w-full bg-mist object-cover object-top" />
          <figcaption className="mt-2 text-quiet">Recorded on {example.date}, on someone who agreed to be shown. AI-generated try-on by Clothsy AI, ready in {example.seconds} s.</figcaption>
        </figure>
      )}
      {on === false && <p className="mt-3 bg-mist p-4 text-quiet">{example ? "Trying it on your own photo is switched off right now." : "Photo try-on is switched off on this server."} The movement test above still works.</p>}
      {on !== false && phase.at !== "done" && (
        <div className="mt-3 space-y-4">
          <p className="text-quiet">Add a full-length photo. Clothsy AI puts this garment on you, and the picture stands beside the test.</p>
          <label className="flex items-start gap-3">
            <input type="checkbox" checked={consent} disabled={phase.at === "working"} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-ink" />
            <span>I am 18 or over, this is a photo of me, and I agree to it being sent to Clothsy AI to make this picture. <a href="/privacy" className="link">How photos are used</a></span>
          </label>
          <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
          <div className="flex flex-wrap gap-3">
            {photo && <button className="btn btn-ink" disabled={!consent || phase.at === "working"} onClick={() => start(photo)}>Try this one on me</button>}
            <button className={photo ? "btn btn-line" : "btn btn-ink"} disabled={!consent || on === null || phase.at === "working"} onClick={() => input.current?.click()}>{photo ? "Use another photo" : "Choose a photo"}</button>
          </div>
          <div>
            {phase.at === "working" && <p className="font-semibold">{phase.note}<span aria-hidden>, {Math.floor(seconds)} s</span>. The movement test keeps running meanwhile.</p>}
            {phase.at === "failed" && <p role="alert" className="font-semibold text-strain">{phase.message}</p>}
          </div>
        </div>
      )}
      {phase.at === "done" && phase.view.resultUrl && (
        <figure className="mt-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- short-lived signed URL, and optimising would strip the AI label in the file */}
          <img src={phase.view.resultUrl} alt={`AI-generated preview of you wearing the ${worn.map((g) => g.title).join(" and the ")}`} className={clsx("w-full bg-mist", beside && "hidden")} />
          <figcaption className="mt-2 text-quiet">
            {phase.view.testServer ? "Test server picture, not a real try-on." : "AI-generated try-on by Clothsy AI. Real fit, colour and drape may differ."}
            {` Ready in ${(phase.tookMs / 1000).toFixed(1)} s.`}
            {phase.view.verify && ` ${COLOUR[phase.view.verify.verdict]}${phase.view.verify.colour.deltaE00 !== null ? ` (difference ${phase.view.verify.colour.deltaE00.toFixed(1)})` : ""}.`}
          </figcaption>
          {goesWith.length > 0 && (
            <div className="mt-4">
              <h3 className="text-lg">Wear it with</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {goesWith.map((g) => <button key={g.id} className="btn btn-ink" onClick={() => addPiece(phase.view.id, g)}>{g.title}</button>)}
              </div>
            </div>
          )}
          <button className="btn btn-line mt-3" onClick={() => { begin(); setPhase({ at: "idle" }); }}>Start over</button>
        </figure>
      )}
    </section>
  );
}
