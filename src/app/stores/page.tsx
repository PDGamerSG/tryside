import type { Metadata } from "next";
import Script from "next/script";
import { Footer, Header } from "@/components/site/chrome";

export const metadata: Metadata = { title: "For stores" };

const EMBED = `<button data-tryside="rigid-jean-f">Test it in motion</button>
<script async src="https://YOUR-TRYSIDE-HOST/widget.js"></script>`;
const SAVE = `curl -X POST https://YOUR-TRYSIDE-HOST/api/v1/fit \\
  -H "Authorization: Bearer $TRYSIDE_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d @report.json`;

const Code = ({ children }: { children: string }) => <pre className="overflow-x-auto rounded-2xl bg-ink p-5 text-[0.92rem] leading-relaxed text-paper"><code>{children}</code></pre>;

export default function Stores() {
  return (
    <>
      <div className="bg-signal">
        <Header />
        <div className="mx-auto max-w-[88rem] px-5 pb-16 pt-12 sm:px-8">
          <h1 className="max-w-[13ch] text-[clamp(2.75rem,6.4vw,5.6rem)] leading-[0.92]">Show how it moves, before it ships</h1>
          <p className="mt-6 max-w-[52ch] text-lg sm:text-xl">Add a movement test to a product page with one button. It needs your size chart, the fabric and one product photo. No 3D scans.</p>
          <button data-tryside="rigid-jean-f" className="btn btn-ink mt-8">Open the live widget</button>
        </div>
      </div>
      <main className="mx-auto grid max-w-[88rem] gap-x-16 gap-y-14 px-5 py-20 sm:px-8 lg:grid-cols-2">
        <section className="min-w-0 space-y-4"><h2 className="text-3xl">Put it on a product page</h2><p className="max-w-[60ch] text-quiet">The button opens the test in a window over your page. Your shopper never leaves.</p><Code>{EMBED}</Code></section>
        <section className="min-w-0 space-y-4"><h2 className="text-3xl">Save ratings from your system</h2><p className="max-w-[60ch] text-quiet">Store a finished report and fetch it later by garment. Send the same id again and it is saved once.</p><Code>{SAVE}</Code></section>
      </main>
      <Footer />
      <Script src="/widget.js" strategy="afterInteractive" />
    </>
  );
}
