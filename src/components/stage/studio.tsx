"use client";
import { useEffect, useState } from "react";
import type { Move } from "@/contracts";
import { key, useLab } from "@/lab/store";
import { getGarment } from "@/lib/catalog";
import type { Marks } from "./garment";
import { Stage } from "./lazy";

/** One still, set up from the address: ?garment=&size=&against=&move=&at=&marks=&turn=&empty=1&room=left,right,top,bottom */
export function Studio() {
  const { open, set, results, size, move, against } = useLab(), [turn, setTurn] = useState<number | null>(null), [drawn, setDrawn] = useState(false), [at, setAt] = useState(0), [room, setRoom] = useState([0, 0, 0.01, 0.01]);
  useEffect(() => {
    const q = new URLSearchParams(location.search), g = getGarment(q.get("garment") ?? "rigid-jean-f")!;
    open(g, undefined, { size: q.get("size") ?? "M", move: (q.get("move") ?? "sit") as Move, against: q.get("against") ?? undefined });
    set({ playing: false, marks: (q.get("marks") ?? "none") as Marks, empty: q.get("empty") === "1" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the address is only known in the browser
    setAt(Number(q.get("at") ?? 0.5)); setTurn(Number(q.get("turn") ?? 0.42));
    if (q.get("room")) setRoom(q.get("room")!.split(",").map(Number));
  }, [open, set]);
  const run = results[key(size, move)], ready = !!run && (!against || !!results[key(against, move)]);
  useEffect(() => { if (run) set({ frame: at * (run.frames - 1) }); }, [run, at, set]);
  if (turn === null) return null;
  return <div className="fixed inset-0" data-ready={ready && drawn}><Stage controls={false} room={{ left: room[0], right: room[1], top: room[2], bottom: room[3], turn }} onDrawn={() => setDrawn(true)} /></div>;
}
