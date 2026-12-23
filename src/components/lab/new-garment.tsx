"use client";
import clsx from "clsx";
import { useEffect, useRef, useState } from "react";
import type { BodySex, Garment, GarmentKind, GarmentSize, Zone } from "@/contracts";
import { FABRICS } from "@/fit/fabrics";
import { cutOut, type Cutout } from "@/lib/cutout";
import { CHART_ZONES, typicalChart } from "@/lib/typical";
import { Lab } from "./lab";

const KINDS: { id: GarmentKind; label: string }[] = [{ id: "tee", label: "T-shirt" }, { id: "shirt", label: "Shirt" }, { id: "trousers", label: "Trousers" }, { id: "dress", label: "Dress" }];
const ZONE: Record<Zone, string> = { bust: "Chest", waist: "Waist", hip: "Hip", thigh: "Thigh", upperarm: "Upper arm", neck: "Neck" };

type Rows = { label: string; girths: Partial<Record<Zone, number>> }[];
interface Read {
  garment: { kind: GarmentKind; fabricId: string; title: string; sizes: GarmentSize[] };
  notes: string[];
}

export function NewGarment() {
  const [cut, setCut] = useState<Cutout | null>(null);
  const [kind, setKind] = useState<GarmentKind>("tee");
  const [sex, setSex] = useState<BodySex>("f");
  const [fabricId, setFabric] = useState("cotton-jersey");
  const [title, setTitle] = useState("My garment");
  const [rows, setRows] = useState<Rows>([]);
  const [typical, setTypical] = useState(false);
  const [chart, setChart] = useState("");
  const [reader, setReader] = useState(false);
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [garment, setGarment] = useState<Garment | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { fetch("/api/status").then((r) => r.json()).then((s) => setReader(Boolean(s.garmentReading?.on))).catch(() => {}); }, []);

  const choose = async (file: File) => {
    setNote("");
    setBusy("Cutting out the garment");
    try {
      const c = await cutOut(file);
      setCut(c);
      if (c.cover < 0.05 || c.cover > 0.93) setNote("The garment was hard to separate from its background. A photo on a plain backdrop works best.");
    } catch {
      setNote("This photo could not be read. Use a JPEG or PNG.");
    }
    setBusy("");
  };

  const read = async () => {
    if (!cut) return;
    setBusy("Reading the photo and size chart");
    const form = new FormData();
    form.set("photo", cut.photo, "garment.jpg");
    if (chart.trim()) form.set("chartText", chart);
    try {
      const r = await fetch("/api/garment/read", { method: "POST", body: form });
      const body = (await r.json()) as Read & { error?: string };
      if (!r.ok) throw new Error(body.error);
      setKind(body.garment.kind);
      setFabric(body.garment.fabricId);
      setTitle(body.garment.title);
      if (body.garment.sizes.length) { setRows(body.garment.sizes.map((s) => ({ label: s.label, girths: s.girths }))); setTypical(false); }
      setNote(body.notes.slice(0, 2).join(" "));
    } catch (e) {
      setNote((e as Error).message || "The photo could not be read. Fill in the chart yourself.");
    }
    setBusy("");
  };

  const zones = CHART_ZONES[kind];
  const complete = rows.length > 0 && rows.every((r) => r.label.trim() && zones.every((z) => (r.girths[z] ?? 0) > 20)) && new Set(rows.map((r) => r.label.trim())).size === rows.length;

  const test = async () => {
    if (!cut || !complete) return;
    setBusy("Preparing the test");
    const sizes = rows.map((r) => ({ label: r.label.trim(), girths: Object.fromEntries(zones.map((z) => [z, r.girths[z]!])) }));
    const about = { title: title.trim() || "My garment", kind, fabricId, color: cut.color };
    let id = "own_local";
    try {
      const form = new FormData();
      form.set("photo", cut.photo, "garment.jpg");
      Object.entries(about).forEach(([k, v]) => form.set(k, v));
      const r = await fetch("/api/garment/add", { method: "POST", body: form });
      if (r.ok) id = (await r.json()).garmentId;
    } catch { /* The movement test needs no server. Only photo try-on does. */ }
    setBusy("");
    setGarment({ ...about, id, sex, sizes, imageUrl: "", printUrl: cut.printUrl });
    window.scrollTo(0, 0);
  };

  if (garment) return <Lab garment={garment} note={typical ? "Based on a typical size chart, not this garment's own. Treat the sizes as a rough guide." : undefined} />;

  const step = "border-t-2 border-ink pt-5";
  const pill = (on: boolean) => clsx("min-h-11 rounded-full px-4 font-semibold", on ? "bg-ink text-paper" : "shadow-[inset_0_0_0_2px_#000] hover:bg-black/5");
  return (
    <div className="mx-auto max-w-[60rem] px-5 pb-24 pt-8 sm:px-8">
      <h1 className="text-[clamp(2.5rem,6vw,4.75rem)] leading-[0.94]">Test your own garment</h1>
      <p className="mt-5 max-w-[56ch] text-lg">Add one photo and the size chart. The colour and print go onto the 3D cloth, and every size is tested on your measurements.</p>
      <div className="mt-10 space-y-10 rounded-3xl bg-paper p-5 sm:p-9">
        <section className="grid gap-5 sm:grid-cols-[14rem_1fr]">
          <button onClick={() => input.current?.click()} className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-chalk font-semibold hover:bg-black/10">
            {/* eslint-disable-next-line @next/next/no-img-element -- local data URL */}
            {cut ? <img src={cut.printUrl} alt="Your garment, cut out" className="size-full object-contain" /> : "Choose a photo"}
          </button>
          <div className="space-y-3">
            <h2 className="text-2xl">Garment photo</h2>
            <p className="max-w-[48ch] text-quiet">Front view on a plain background, nobody wearing it. JPEG or PNG.</p>
            {cut && <button className="btn btn-line" onClick={() => input.current?.click()}>Use another photo</button>}
            <input ref={input} type="file" accept="image/jpeg,image/png" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void choose(f); }} />
          </div>
        </section>

        <section className={clsx(step, "space-y-5")}>
          <h2 className="text-2xl">What is it?</h2>
          <label className="block"><span className="text-quiet">Name</span>
            <input value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className="mt-1 h-12 w-full max-w-md rounded-xl bg-chalk px-4 text-lg" /></label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Kind">{KINDS.map((k) => <button key={k.id} aria-pressed={kind === k.id} className={pill(kind === k.id)} onClick={() => { setKind(k.id); if (k.id === "dress") setSex("f"); if (typical) setRows([]); }}>{k.label}</button>)}</div>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Body">{(["f", "m"] as const).map((s) => <button key={s} aria-pressed={sex === s} disabled={s === "m" && kind === "dress"} className={clsx(pill(sex === s), "disabled:opacity-35")} onClick={() => setSex(s)}>{s === "f" ? "Women's body" : "Men's body"}</button>)}</div>
          <label className="block"><span className="text-quiet">Fabric</span>
            <select value={fabricId} onChange={(e) => setFabric(e.target.value)} className="mt-1 block h-12 w-full max-w-md rounded-xl bg-chalk px-3 text-lg">{FABRICS.map((f) => <option key={f.id} value={f.id}>{f.label}</option>)}</select></label>
        </section>

        <section className={clsx(step, "space-y-4")}>
          <h2 className="text-2xl">Size chart</h2>
          <p className="max-w-[60ch] text-quiet">Use the garment&apos;s own measurements all the way round, in centimetres. If the chart gives widths laid flat, double them.</p>
          {reader && (
            <div className="space-y-3">
              <textarea value={chart} onChange={(e) => setChart(e.target.value)} rows={4} placeholder="Paste the size chart text here" aria-label="Size chart text" className="w-full rounded-xl bg-chalk p-4" />
              <button className="btn btn-line" disabled={!cut || Boolean(busy)} onClick={read}>Read it for me</button>
            </div>
          )}
          {rows.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[26rem] border-separate border-spacing-2">
                <thead><tr className="text-left text-quiet"><th className="font-semibold">Size</th>{zones.map((z) => <th key={z} className="font-semibold">{ZONE[z]}</th>)}<th><span className="sr-only">Remove</span></th></tr></thead>
                <tbody>{rows.map((r, i) => (
                  <tr key={i}>
                    <td><input value={r.label} maxLength={8} aria-label={`Size ${i + 1} name`} onChange={(e) => setRows(rows.map((x, k) => (k === i ? { ...x, label: e.target.value } : x)))} className="h-11 w-20 rounded-lg bg-chalk px-3 font-bold" /></td>
                    {zones.map((z) => <td key={z}><input type="number" inputMode="decimal" min={20} max={250} step={0.5} value={r.girths[z] ?? ""} aria-label={`${r.label || "Size"} ${ZONE[z]}`} onChange={(e) => { setTypical(false); setRows(rows.map((x, k) => (k === i ? { ...x, girths: { ...x.girths, [z]: e.target.value === "" ? undefined : Number(e.target.value) } } : x))); }} className="h-11 w-full min-w-20 rounded-lg bg-chalk px-3" /></td>)}
                    <td><button aria-label={`Remove size ${r.label}`} onClick={() => setRows(rows.filter((_, k) => k !== i))} className="size-11 rounded-full text-xl hover:bg-chalk">×</button></td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <button className="btn btn-line" disabled={rows.length >= 8} onClick={() => setRows([...rows, { label: ["S", "M", "L", "XL"][rows.length] ?? "", girths: {} }])}>Add a size</button>
            <button className="btn btn-line" onClick={() => { setRows(typicalChart(kind, sex)); setTypical(true); }}>I don&apos;t have the chart</button>
          </div>
          {typical && <p className="font-semibold">These are typical numbers, not this garment&apos;s own. The result will be a rough guide.</p>}
        </section>

        <div className={clsx(step, "flex flex-wrap items-center gap-4")}>
          <button className="btn btn-ink" disabled={!cut || !complete || Boolean(busy)} onClick={test}>Test it in motion</button>
          <p aria-live="polite" className="font-semibold">{busy ? `${busy}…` : note || (!cut ? "Add a photo to start." : !complete ? "Fill in every size to start." : "")}</p>
        </div>
      </div>
    </div>
  );
}
