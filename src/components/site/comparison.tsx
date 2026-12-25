/** Growth from standing, from docs/measured.md. Women only: we found no figures for men. */
const ROWS = [
  { what: "Hip, sitting down", ours: "+8.9%", real: "+3.0 to +7.0%", note: "Two studies, 47 women. We are on the strict side." },
  { what: "Thigh, sitting down", ours: "+3.3%", real: "+1.3 to +2.0%", note: "The same two studies." },
  { what: "Waist, sitting down", ours: "0.0%", real: "+0.9 to +8.0%", note: "A gap. Waistbands can feel tighter than we say." },
  { what: "Chest, arms raised", ours: "+4.0%", real: "\u22120.9%", note: "25 women. The back widens by 9%, so we sit in between." },
  { what: "Hip, one step", ours: "+2.9%", real: "+1.0%", note: "25 women." },
];

export function Comparison({ rows = ROWS.length }: { rows?: number }) {
  return (
    <table className="w-full border-collapse text-left sm:text-lg">
      <thead><tr className="border-b-[1.5px] border-ink"><th scope="col" className="py-3 pr-4 font-semibold">Change from standing</th><th scope="col" className="py-3 pr-4 font-semibold">Tryside</th><th scope="col" className="py-3 font-semibold">Measured</th></tr></thead>
      <tbody>{ROWS.slice(0, rows).map((c) => (
        <tr key={c.what} className="border-b border-ink/25 align-top">
          <th scope="row" className="py-4 pr-3 font-normal sm:pr-4"><span className="font-semibold">{c.what}</span><span className="mt-1 block text-[0.92rem] sm:text-base">{c.note}</span></th>
          <td className="display py-4 pr-3 whitespace-nowrap text-base min-[22rem]:text-lg sm:pr-4 sm:text-3xl">{c.ours}</td><td className="display py-4 text-base leading-tight min-[22rem]:text-lg sm:whitespace-nowrap sm:text-3xl">{c.real}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}
