"use client";
import { useEffect, useState } from "react";
import type { Garment } from "@/contracts";
import { cutOut } from "@/lib/cutout";
import { NO_PHOTO, keepOwn } from "@/lib/own";
import { storeGarment, type StoreButton } from "@/lib/store-garment";
import { Lab } from "./lab";

const MOST_BYTES = 15 * 1024 * 1024;

/** Waits for the store's page to send the garment written on its button, then tests it. See public/widget.js. */
export function StoreWidget() {
  const [garment, setGarment] = useState<Garment | null>(null);
  const [problem, setProblem] = useState("");
  useEffect(() => {
    let live = true;
    const hear = async (e: MessageEvent) => {
      if (e.source !== window.parent || e.data?.type !== "tryside:garment") return;
      // One garment for each opening. The page around us must not swap it after the shopper has agreed to something.
      window.removeEventListener("message", hear);
      try {
        const about = storeGarment((e.data.button ?? {}) as StoreButton);
        const photo = e.data.photo instanceof Blob && e.data.photo.size <= MOST_BYTES ? (e.data.photo as Blob) : null;
        // Without a photo the test still runs, in a plain colour. Only the try-on needs the picture.
        const cut = photo && await cutOut(photo).catch(() => null);
        const { title, kind, fabricId } = about, color = cut?.color ?? about.color;
        const id = cut ? keepOwn(cut.photo, { title, kind, fabricId, color }) : NO_PHOTO;
        if (live) setGarment({ ...about, color, id, imageUrl: "", printUrl: cut?.printUrl });
      } catch (error) {
        if (live) setProblem((error as Error).message);
      }
    };
    window.addEventListener("message", hear);
    // Holds nothing private, and the store's address is not known here.
    window.parent.postMessage({ type: "tryside:ready" }, "*");
    return () => { live = false; window.removeEventListener("message", hear); };
  }, []);
  if (garment) return <Lab garment={garment} store />;
  return (
    <div className="grid min-h-svh place-items-center p-8 text-center" role="status">
      {problem ? <div className="max-w-[40ch]"><h1 className="text-2xl">This button needs a change</h1><p className="mt-3 text-lg">{problem}</p></div> : <p className="text-lg font-semibold">Getting the garment ready…</p>}
    </div>
  );
}
