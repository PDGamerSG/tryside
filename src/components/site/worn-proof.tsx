import clsx from "clsx";
import type { Move, Verdict } from "@/contracts";
import data from "@/data/worn.json";
import { MOVE_LABEL, VERDICT_WORD } from "@/lib/words";

interface Worn { people: number; garments: number; moves: number; same: number; sameSide: number; missedPull: number; falseAlarm: number; rows: { person: string; garment: string; size: string; move: Move; said: Verdict; felt: Verdict }[] }

/** What people felt beside what was predicted before they dressed, from tools/wearers. Null until someone has done it. */
export const worn = (): Worn | null => ((data as Partial<Worn>).moves && (data as Partial<Worn>).rows ? (data as unknown as Worn) : null);

export function WornProof() {
  const w = worn();
  if (!w) return null;
  return (
    <section>
      <h2 className="text-4xl sm:text-5xl">Tested on real people</h2>
      <p className="mt-4 max-w-[62ch] text-lg">{w.people} {w.people === 1 ? "person" : "people"}, {w.garments} garments, {w.moves} moves. On whether it pulls, Tryside agreed with them in {w.sameSide} of {w.moves}. Pulls it missed: {w.missedPull}. Pulls it warned of that nobody felt: {w.falseAlarm}.</p>
      <p className="mt-3 max-w-[62ch] text-lg text-quiet">Each prediction was saved before the person got dressed. The word was exactly the same in {w.same} of {w.moves}. A small group, not a study.</p>
      <div className="mt-8 overflow-x-auto">
        <table className="w-full border-collapse text-left sm:text-lg">
          <thead><tr className="border-b-[1.5px] border-ink">{["Person", "Garment", "Move", "Tryside said", "They felt"].map((h) => <th key={h} scope="col" className="py-3 pr-4 font-semibold">{h}</th>)}</tr></thead>
          <tbody>{w.rows.map((r) => (
            <tr key={`${r.person}${r.garment}${r.size}${r.move}`} className={clsx("border-b border-rule", r.said !== r.felt && "bg-mist")}>
              <th scope="row" className="py-3 pl-2 pr-4 font-normal">{r.person}</th><td className="py-3 pr-4">{r.garment}, {r.size}</td><td className="py-3 pr-4">{MOVE_LABEL[r.move]}</td><td className="py-3 pr-4">{VERDICT_WORD[r.said]}</td><td className="py-3 pr-2 font-semibold">{VERDICT_WORD[r.felt]}{r.said !== r.felt && <span className="sr-only">, not the same</span>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </section>
  );
}
