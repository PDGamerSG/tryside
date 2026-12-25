"use client";
import Link from "next/link";
import { useState } from "react";
import type { FitReport, Move, Zone } from "@/contracts";
import { useLab } from "@/lab/store";
import { ZONE_LABEL } from "@/lib/words";

interface Insight { samples: number; enough: boolean; trouble: { zone: Zone; move: Move; share: number }[]; better: { garmentId: string; title: string }[]; error?: string }
const DOING: Record<Move, string> = { walk: "walking", sit: "sitting", reach: "reaching up", bend: "bending", climb: "climbing stairs" };

/** What earlier tests on bodies near this one ran into. Only a broad size range is sent for storage. */
export function Similar() {
  const { report, garment, body, whose } = useLab();
  const [hit, setHit] = useState<{ of: FitReport; data: Insight } | null>(null);
  const [busy, setBusy] = useState(false);
  // Our sample bodies are not shoppers, and must not be counted as such.
  if (whose.kind !== "own" || !report || !garment || garment.id.startsWith("own_")) return null;
  const compare = async () => {
    setBusy(true);
    try {
      const r = await fetch("/api/insights", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ garmentId: garment.id, body, report, reportId: crypto.randomUUID() }) });
      setHit({ of: report, data: await r.json() });
    } catch {
      setHit({ of: report, data: { samples: 0, enough: false, trouble: [], better: [], error: "The comparison is not available right now." } });
    }
    setBusy(false);
  };
  const data = hit?.of === report ? hit.data : null;
  const worst = data?.trouble?.[0];
  return (
    <section aria-labelledby="like-h">
      <h2 id="like-h" className="text-2xl">Bodies close to yours</h2>
      {!data ? (
        <>
          <p className="mt-2 text-quiet">See where this kind of garment got tight in other tests. We store your test under a broad size range, not your exact numbers.</p>
          <button className="btn btn-line mt-3" disabled={busy} onClick={compare}>{busy ? "Comparing…" : "Compare"}</button>
        </>
      ) : data.error ? <p className="mt-2 font-semibold text-strain">{data.error}</p> : !data.enough ? (
        <p className="mt-2 text-quiet">Only {data.samples} {data.samples === 1 ? "test" : "tests"} so far on bodies in your range. That is too few to say anything useful.</p>
      ) : (
        <div className="mt-2 space-y-2">
          <p>{worst ? `In ${Math.round(worst.share * 100)}% of ${data.samples} tests, this cut got too tight at the ${ZONE_LABEL[worst.zone]} when ${DOING[worst.move]}.` : `No tight spots in ${data.samples} tests.`}</p>
          {data.better.filter((b) => b.garmentId !== garment.id).slice(0, 2).map((b) => <p key={b.garmentId}><Link className="font-semibold link" href={`/test/${b.garmentId}`}>{b.title}</Link> moves better in this range.</p>)}
        </div>
      )}
    </section>
  );
}
