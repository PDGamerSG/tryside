import type { Metadata } from "next";
import Link from "next/link";
import Script from "next/script";
import { Footer, Header } from "@/components/site/chrome";
import range from "@/data/jean-range.json";
import { FABRICS } from "@/fit/fabrics";
import { publicOrigin } from "@/server/env";

export const metadata: Metadata = { title: "For stores" };

const HOST = publicOrigin() ?? "https://YOUR-TRYSIDE-HOST";
const EMBED = `<button data-tryside
  data-title="Striped cotton tee"
  data-kind="tee" data-sex="m" data-fabric="cotton-jersey"
  data-photo="/photos/striped-tee.jpg"
  data-sizes="S: chest 98, waist 94, hip 98;
              M: chest 104, waist 100, hip 104;
              L: chest 110, waist 106, hip 110">
  Test it in motion
</button>
<script async
  src="${HOST}/widget.js"></script>`;
const SAVE = `curl -X POST ${HOST}/api/v1/fit \\
  -H "Authorization: Bearer $TRYSIDE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d @report.json`;

const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto bg-ink p-5 text-[0.92rem] leading-relaxed text-paper"><code>{children}</code></pre>;

export default function Stores() {
  return (
    <>
      <div className="bg-ground"><Header /></div>
      <main>
      <div className="bg-ground">
        <div className="mx-auto max-w-[100rem] px-5 pb-16 pt-12 sm:px-8">
          <h1 className="max-w-[13ch] text-[clamp(2.75rem,6.4vw,5.6rem)] leading-[0.92]">Show how it moves, before it ships</h1>
          <p className="mt-6 max-w-[52ch] text-lg sm:text-xl">Add a movement test to a product page with one button. It needs your size chart, the fabric and one product photo. No 3D scans.</p>
          <button data-tryside data-title="Striped cotton tee" data-kind="tee" data-sex="m" data-fabric="cotton-jersey" data-photo="/stores/striped-tee.jpg"
            data-sizes="S: chest 98, waist 94, hip 98; M: chest 104, waist 100, hip 104; L: chest 110, waist 106, hip 110" className="btn btn-ink mt-8 mr-6">Open the live widget</button>
          <Link href="/stores/demo" className="link inline-flex min-h-11 items-center">See it on a product page</Link>
        </div>
      </div>
      <section className="mx-auto grid max-w-[100rem] gap-x-16 gap-y-10 px-5 pt-20 sm:px-8 lg:grid-cols-[1fr_1.15fr]">
        <div>
          <h2 className="text-4xl sm:text-5xl">What this jean&apos;s size chart hides</h2>
          <p className="mt-6 max-w-[48ch] text-lg">A shopper with 100 cm hips passes your chart in M. It pulls when she sits down. Your chart cannot tell her that, and neither can a photo.</p>
          <p className="mt-4 max-w-[48ch] text-lg text-quiet">Size or fit is why online orders come back, say 53% of 100 US clothing companies. <a href="https://coresight.com/research/the-true-cost-of-apparel-returns/" className="link">Coresight Research, 2023</a></p>
        </div>
        <div>
          <table className="w-full border-collapse text-left sm:text-lg">
            <thead><tr className="border-b-[1.5px] border-ink align-bottom"><th scope="col" className="py-3 pr-3 font-semibold">Size</th><th scope="col" className="py-3 pr-3 font-semibold">Fits standing, hips up to</th><th scope="col" className="py-3 pr-3 font-semibold">Sits freely, hips up to</th><th scope="col" className="py-3 font-semibold">In stretch denim, sits freely up to</th></tr></thead>
            <tbody>{range.map((r) => <tr key={r.size} className="border-b border-rule"><th scope="row" className="display py-3 pr-3 text-2xl">{r.size}</th><td className="py-3 pr-3">{r.standing} cm</td><td className="py-3 pr-3 font-semibold text-strain">{r.sitting} cm</td><td className="py-3">{r.stretch} cm</td></tr>)}</tbody>
          </table>
          <p className="mt-4 text-quiet">Worked out by Tryside for our sample rigid jean and a body 165 cm tall. Hips only. Not sales data.</p>
        </div>
      </section>
      <div className="mx-auto grid max-w-[100rem] gap-x-16 gap-y-14 px-5 py-20 sm:px-8 lg:grid-cols-2">
        <section className="min-w-0 space-y-4"><h2 className="text-3xl">Put it on a product page</h2><p className="max-w-[60ch] text-quiet">The button opens the test in a window over your page. Your shopper never leaves. Sizes are the garment&apos;s own measurements all the way round, in centimetres. Many size charts list the body instead, which would make every size look too small. If you have widths laid flat, double them.</p><Code>{EMBED}</Code>
          <p className="max-w-[60ch] text-quiet">When the shopper chooses a size or closes the test, the button receives a <code>tryside:advice</code> event with the advised size, so your page can select it. Their measurements stay in their browser.</p>
          <p className="max-w-[60ch] text-quiet">Works for tees, shirts, trousers and dresses. Fabrics: {FABRICS.map((f) => f.id).join(", ")}.</p></section>
        <section className="min-w-0 space-y-4"><h2 className="text-3xl">Save ratings from your system</h2><p className="max-w-[60ch] text-quiet">Store a finished report and fetch it later by garment. Send the same id again and it is saved once.</p><Code>{SAVE}</Code></section>
      </div>
      </main>
      <Footer />
      <Script src="/widget.js" strategy="afterInteractive" />
    </>
  );
}
