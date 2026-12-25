import type { Metadata } from "next";
import Script from "next/script";
import { Product } from "@/components/site/product";
import { getGarment } from "@/lib/catalog";

export const metadata: Metadata = { title: "A store page with the test on it", robots: { index: false } };

/** An ordinary product page, as a store would have it, with one Tryside button beside its sizes. */
export default function DemoStore() {
  return (
    <>
      <Product garment={getGarment("rigid-jean-f")!} />
      <Script src="/widget.js" strategy="afterInteractive" />
    </>
  );
}
