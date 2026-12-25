import type { Metadata } from "next";
import { Footer, Header } from "@/components/site/chrome";
import { Comparison } from "@/components/site/comparison";
import { PhotoProof } from "@/components/site/photo-proof";
import { WornProof, worn } from "@/components/site/worn-proof";

export const metadata: Metadata = { title: "How accurate is it?", description: "Tryside's moving body next to published measurements of real ones, with the gaps." };

const STUDIES = [
  { name: "Choi and Ashdown, 2010", what: "25 women aged 18 to 24, 3D scans between points marked on the skin. Hip +7.0%, thigh +2.0%, waist +8.0% sitting, hip +1.0% in one step.", url: "https://koreascience.or.kr/article/JAKO201030853092163.page" },
  { name: "Rudolf and others, 2021", what: "22 women aged 20 to 24, by tape. Hip +3.0%, thigh +1.3%, waist +0.9% sitting.", url: "https://www.mdpi.com/1996-1944/14/18/5124/html" },
  { name: "Lee and Ashdown, 2005", what: "25 women in their twenties, by tape. Chest \u22120.9% with arms raised, too small to be sure of. Back between the armholes +9.0%.", url: "https://koreascience.kr/article/JAKO200509408748722.page?lang=en" },
];

export default function Accuracy() {
  return (
    <>
      <div className="bg-ground">
        <Header />
        <div className="mx-auto max-w-[100rem] px-5 pb-16 pt-12 sm:px-8">
          <h1 className="max-w-[14ch] text-[clamp(2.75rem,6.4vw,5.6rem)] leading-[0.92]">How accurate is it?</h1>
          <p className="mt-6 max-w-[56ch] text-lg sm:text-xl">Every rating is an estimate. This page shows what it rests on, and where it is off.</p>
        </div>
      </div>
      <main className="mx-auto max-w-[100rem] space-y-20 px-5 py-20 sm:px-8">
        <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.15fr]">
          <div className="space-y-4 text-lg">
            <h2 className="text-4xl sm:text-5xl">Our moving body next to real ones</h2>
            <p className="max-w-[52ch]">A size is rated by comparing its circumference with how far the body grows in each move. So the body has to grow by the right amount. These are the published measurements we could find.</p>
            <p className="max-w-[52ch] text-quiet">Women only. We found no figures for men, for bending forward or for climbing a step.</p>
          </div>
          <Comparison />
        </section>
        <WornProof />
        <PhotoProof />
        <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.15fr]">
          <h2 className="text-4xl sm:text-5xl">What that means for you</h2>
          <ul className="space-y-6 text-lg">
            <li><h3 className="text-2xl">Hips and thighs: slightly strict</h3><p className="mt-2 max-w-[60ch] text-quiet">With the 7.0% that the scans found, size M of the jean on our home page still has to stretch 4.5%, and is still rated &ldquo;pulls&rdquo;.</p></li>
            <li><h3 className="text-2xl">Waistbands: too kind</h3><p className="mt-2 max-w-[60ch] text-quiet">Our body does not widen at the waist when it sits. Real ones do, by 1% to 8%. If a waistband already sits close, expect it to feel tighter than we say.</p></li>
            <li><h3 className="text-2xl">Fabric: textbook, not your garment</h3><p className="mt-2 max-w-[60ch] text-quiet">How far a fabric stretches is an engineering estimate for its type. Cloth of the same name varies.</p></li>
            {!worn() && <li><h3 className="text-2xl">Not yet done</h3><p className="mt-2 max-w-[60ch] text-quiet">Nobody has yet worn the real garments beside their test. That is our next step.</p></li>}
          </ul>
        </section>
        <section className="grid gap-x-16 gap-y-8 lg:grid-cols-[1fr_1.15fr]">
          <h2 className="text-4xl sm:text-5xl">The studies</h2>
          <ul className="border-t-[1.5px] border-ink text-lg">{STUDIES.map((s) => <li key={s.name} className="border-b border-rule py-5"><a href={s.url} className="link">{s.name}</a><p className="mt-2 max-w-[62ch] text-quiet">{s.what}</p></li>)}</ul>
        </section>
      </main>
      <Footer />
    </>
  );
}
