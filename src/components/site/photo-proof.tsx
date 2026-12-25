import data from "@/data/proof.json";

interface Proof {
  tries: number; failed: number; people: number; date: string | null; medianSeconds: number | null; p90Seconds: number | null; slowestSeconds: number | null;
  colour: { measured: number; median: number | null; wrongMedian: number | null; matches: number; limit: number; nearest: number };
  rows: { garment: string; seconds: number; colour: number | null; wrong: number | null }[];
}

/** Real try-ons through Clothsy, measured by tools/proof. Shows nothing until some have been run. */
export function PhotoProof() {
  const p = data as Partial<Proof>;
  if (!p.tries || !p.rows || !p.colour) return null;
  const c = p.colour, facts = [
    { value: `${p.medianSeconds} s`, name: "Middle time", note: `From choosing a photo to seeing the picture. Nine in ten took ${p.p90Seconds} s or less, and the slowest ${p.slowestSeconds} s.` },
    { value: `${p.tries - (p.failed ?? 0)} of ${p.tries}`, name: "Came back", note: p.failed ? "The rest failed, and cost no credit." : "None failed." },
    ...(c.median === null ? [] : [{ value: String(c.median), name: "Colour difference", note: `CIEDE2000 against the product photo, where ${c.limit} or less is a match.${c.wrongMedian === null ? "" : ` Against the wrong garment it is ${c.wrongMedian}.`}` }]),
  ];
  return (
    <section>
      <h2 className="text-4xl sm:text-5xl">Photo try-on, measured</h2>
      <p className="mt-4 max-w-[60ch] text-lg text-quiet">{p.tries} try-ons through the Clothsy API up to {p.date}, on {p.people} {p.people === 1 ? "person" : "people"}. A small sample.</p>
      <dl className="mt-8 grid gap-8 border-t-[1.5px] border-ink pt-6 sm:grid-cols-3">
        {facts.map((f) => <div key={f.name}><dt className="text-lg font-semibold">{f.name}</dt><dd><span className="display block py-2 text-5xl">{f.value}</span><span className="text-quiet">{f.note}</span></dd></div>)}
      </dl>
      <table className="mt-10 w-full border-collapse text-left sm:text-lg">
        <thead><tr className="border-b-[1.5px] border-ink">{["Garment", "Time", "Colour difference", "Against wrong garments"].map((h) => <th key={h} scope="col" className="py-3 pr-4 font-semibold">{h}</th>)}</tr></thead>
        <tbody>{p.rows.map((r, i) => <tr key={i} className="border-b border-rule"><th scope="row" className="py-3 pr-4 font-normal">{r.garment}</th><td className="py-3 pr-4">{r.seconds} s</td><td className="py-3 pr-4">{r.colour ?? "Not measurable"}</td><td className="py-3">{r.wrong ?? "Not measurable"}</td></tr>)}</tbody>
      </table>
    </section>
  );
}
