"use client";
import { useState } from "react";
import { toast } from "sonner";
import { getFabric } from "@/fit/fabrics";
import { useLab } from "@/lab/store";
import { VERDICT_WORD } from "@/lib/words";
import { useRating } from "./rate";

const W = 1080, H = 1350;

/** The part of the stage that is painted solid, in the canvas's own pixels. */
function solid(stage: HTMLCanvasElement) {
  const n = 160, small = document.createElement("canvas");
  small.width = small.height = n;
  const g = small.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(stage, 0, 0, n, n);
  const { data } = g.getImageData(0, 0, n, n);
  let left = n, right = 0, top = n, bottom = 0;
  for (let i = 0; i < n * n; i++) if (data[i * 4 + 3] > 235) { const x = i % n, y = (i / n) | 0; left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
  const w = stage.width / n, h = stage.height / n;
  return right ? { left: left * w, right: right * w, top: top * h, bottom: bottom * h } : { left: 0, right: stage.width, top: 0, bottom: stage.height };
}

/** Puts the dummy as it stands now, the advice and every size's result on one picture to send to a friend. */
export function SaveCard({ made }: { made: string }) {
  const { garment, size, against, move, report, early, body, mine } = useLab(), rating = useRating(), [busy, setBusy] = useState(false);
  const answer = report ?? early;
  if (!garment || !answer) return null;

  const draw = async (): Promise<Blob> => {
    const c = document.createElement("canvas"), g = c.getContext("2d")!, page = getComputedStyle(document.querySelector("h1")!).fontFamily, text = getComputedStyle(document.body).fontFamily;
    c.width = W; c.height = H;
    await document.fonts.ready;
    const ink = "#101b3b", write = (words: string, x: number, y: number, font: string, colour = ink, wide = W - 144) => {
      g.font = font; g.fillStyle = colour;
      let line = "", at = y;
      const high = Number(/([\d.]+)px/.exec(font)![1]) * 1.16;
      for (const word of words.split(" ")) {
        if (line && g.measureText(`${line} ${word}`).width > wide) { g.fillText(line, x, at); line = word; at += high; } else line = line ? `${line} ${word}` : word;
      }
      g.fillText(line, x, at);
      return at + high;
    };
    g.fillStyle = "#9fc3de"; g.fillRect(0, 0, W, H);
    const cloth = garment.fabricId === made ? "" : `, if it were ${getFabric(garment.fabricId)!.label.toLowerCase()}`;
    let y = write(garment.title + cloth, 72, 120, `760 44px ${page}`);
    y = write(answer.recommended ? `${mine ? "Get" : "Size"} ${answer.recommended}` : "Not sure", 72, y + 86, `760 132px ${page}`);
    write(answer.reasons[0] ?? "", 72, y - 64, `600 36px ${text}`);
    const stage = document.querySelector<HTMLCanvasElement>("#stage canvas");
    if (stage?.width) {
      // Where the figure is: everything solid. Its shadow on the floor is half clear, and the rest of the stage is empty.
      const box = solid(stage), high = (box.bottom - box.top) * 1.06, tall = 700, wide = (high * W) / tall, middle = (box.left + box.right) / 2;
      g.drawImage(stage, middle - wide / 2, box.top - high * 0.02, wide, high, 0, 404, W, tall);
    }
    const row = garment.sizes.map((s) => ({ label: s.label, r: rating(s.label, move) })), step = (W - 144) / row.length;
    row.forEach(({ label, r }, i) => {
      const x = 72 + step * (i + 0.5), bad = r?.verdict === "tight" || r?.verdict === "fail", [rx, ry, line] = r ? { good: [18, 18, 4], snug: [23, 16, 5], tight: [31, 14, 7], fail: [34, 13, 8] }[r.verdict] : [18, 18, 4];
      g.beginPath(); g.ellipse(x, 1160, rx, ry, 0, 0, Math.PI * 2); g.strokeStyle = bad ? "#a51d00" : ink; g.lineWidth = line; g.setLineDash(r?.verdict === "fail" ? [24, 11] : []); g.stroke(); g.setLineDash([]);
      g.textAlign = "center";
      write(label, x, 1222, `760 ${label === answer.recommended ? 48 : 34}px ${page}`);
      write(r ? VERDICT_WORD[r.verdict] : "", x, 1254, `600 23px ${text}`, bad ? "#a51d00" : ink);
      g.textAlign = "left";
    });
    write(`${{ walk: "Walking", sit: "Sitting", reach: "Reaching", bend: "Bending", climb: "Climbing" }[move]}, on a body of ${Math.round(body.heightCm)} cm. An estimate by Tryside, ${location.host}`, 72, 1314, `500 24px ${text}`);
    return new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("empty"))), "image/png"));
  };

  const save = async () => {
    setBusy(true);
    try {
      const file = new File([await draw()], `tryside-${garment.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`, { type: "image/png" });
      // Phones offer their own share sheet. A computer just saves the picture.
      if (window.matchMedia("(pointer: coarse)").matches && navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: garment.title });
      else {
        const a = document.createElement("a"), url = URL.createObjectURL(file);
        a.href = url; a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error("The picture could not be made. Try again.");
    }
    setBusy(false);
  };
  return (
    <section aria-labelledby="card-h">
      <h2 id="card-h" className="text-2xl">Keep this result</h2>
      <p className="mt-2 text-quiet">One picture with the dummy as it stands now{against ? `, sizes ${size} and ${against},` : ""} and the result for every size.</p>
      <button className="btn btn-line mt-3" disabled={busy} onClick={save}>{busy ? "Drawing…" : "Save or share"}</button>
    </section>
  );
}
