import Image from "next/image";
import Link from "next/link";
import { Footer, Header } from "@/components/site/chrome";
import { Comparison } from "@/components/site/comparison";
import { HeroStage } from "@/components/site/hero-stage";
import { PreloadTest } from "@/components/site/preload";
import { Ring } from "@/components/site/ring";
import { SamePicture } from "@/components/site/same-picture";
import { getFabric } from "@/fit/fabrics";
import { GARMENTS, getGarment } from "@/lib/catalog";
import { recorded } from "@/lib/recorded";

const price = (cents = 0, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);

/** Shots of the real test, taken by tools/pictures. */
const SHOTS = [
  { move: "walk", title: "Walk", text: "Hips and thighs" }, { move: "sit", title: "Sit", text: "Hips and thighs" }, { move: "reach", title: "Reach", text: "Chest and hem" },
  { move: "bend", title: "Bend", text: "Hips and thighs" }, { move: "climb", title: "Climb", text: "One thigh at a time" },
];

export default function Home() {
  const picture = recorded("rigid-jean-f");
  return (
    <>
      <PreloadTest garment={getGarment("rigid-jean-f")!} />
      <main>
      <div className="flex flex-col bg-ground lg:h-svh lg:min-h-[44rem]">
        <Header />
        <HeroStage />
      </div>

      <section className="mx-auto grid max-w-[100rem] gap-x-16 gap-y-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:py-28">
        <h2 className="text-5xl sm:text-6xl lg:text-7xl">The rings tell you where it pulls</h2>
        <div className="space-y-8 text-lg">
          <p className="max-w-[56ch]">Engineers print small circles on sheet metal to see where it stretches. We print them on clothes, then sit, reach, bend, climb and walk in them.</p>
          <dl className="border-t-[1.5px] border-ink">
            {([["good", "Round", "The cloth is at ease."], ["snug", "Slightly oval", "Past easy, but it still gives."], ["tight", "Red oval", "Stretched past what feels comfortable."], ["fail", "Broken", "The cloth would have to stretch further than it can."]] as const).map(([v, name, text]) => (
              <div key={v} className="grid grid-cols-[4.5rem_9rem_1fr] items-center gap-3 border-b border-rule py-3.5 max-sm:grid-cols-[4rem_1fr]">
                <dt className="contents"><Ring verdict={v} className="h-8 w-14" /><span className="font-semibold">{name}</span></dt>
                <dd className="text-quiet max-sm:col-start-2">{text}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section className="overflow-hidden bg-ground pt-20 lg:pt-24" aria-labelledby="moves-h">
        <div className="mx-auto max-w-[100rem] px-5 sm:px-8">
          <h2 id="moves-h" className="text-5xl sm:text-6xl">Every size, five moves</h2>
          <ul className="mt-6 flex gap-2 overflow-x-auto pb-10 max-lg:-mx-5 max-lg:snap-x max-lg:px-5 lg:grid lg:grid-cols-5 lg:gap-0 lg:overflow-visible">
            {SHOTS.map((s) => (
              <li key={s.move} className="w-[62vw] max-w-80 shrink-0 snap-center text-center lg:w-auto lg:max-w-none">
                <div className="relative aspect-[7/10] lg:-mx-[7%]"><Image src={`/site/move-${s.move}.webp`} alt="" fill unoptimized loading="lazy" className="object-contain object-bottom [mask-image:linear-gradient(to_right,#000_80%,transparent)]" /></div>
                <h3 className="mt-3 text-3xl">{s.title}</h3>
                <p className="mt-1 font-medium">{s.text}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="garments" className="scroll-mt-4 bg-mist">
        <div className="mx-auto max-w-[100rem] px-5 py-20 sm:px-8 lg:py-24">
          <div className="flex flex-wrap items-end justify-between gap-5">
            <h2 className="text-5xl sm:text-6xl">Pick something to test</h2>
            <Link href="/test/new" className="link text-lg">Use a photo of my own garment</Link>
          </div>
          <ul className="mt-12 grid grid-cols-2 gap-x-5 gap-y-12 lg:grid-cols-4">
            {GARMENTS.map((g) => (
              <li key={g.id}>
                <Link href={`/test/${g.id}`} className="group block">
                  <div className="relative aspect-[4/5] overflow-hidden bg-paper">
                    <Image src={g.imageUrl} alt="" fill sizes="(min-width: 64rem) 24vw, 48vw" className="object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]" />
                  </div>
                  <h3 className="mt-4 text-xl underline-offset-4 group-hover:underline">{g.title}</h3>
                  <p className="mt-1 text-quiet">{getFabric(g.fabricId)?.label}, {price(g.priceCents, g.currency)}</p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="mx-auto grid max-w-[100rem] gap-x-16 gap-y-12 px-5 py-20 sm:px-8 lg:grid-cols-2 lg:py-28">
        <div>
          <h2 className="text-5xl sm:text-6xl">Two questions, two answers</h2>
          <p className="mt-6 max-w-[48ch] text-lg text-quiet">A try-on picture looks the same whatever size you order. So we ask both.</p>
        </div>
        {picture ? <SamePicture picture={picture} /> : <div className="grid gap-10 sm:grid-cols-2">
          <div className="border-t-[1.5px] border-ink pt-4"><h3 className="text-2xl">How does it look?</h3><p className="mt-3 text-lg text-quiet">Add a photo of yourself. Clothsy AI puts the garment on you, and we check its colour against the product photo.</p></div>
          <div className="border-t-[1.5px] border-ink pt-4"><h3 className="text-2xl">How does it move?</h3><p className="mt-3 text-lg text-quiet">Enter your tape measurements. A dummy with your body wears every size through five moves, in your browser.</p></div>
        </div>}
      </section>

      <section className="bg-ground">
        <div className="mx-auto grid max-w-[100rem] gap-x-16 gap-y-10 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.15fr] lg:py-28">
          <div>
            <h2 className="text-[2rem] min-[22rem]:text-[2.4rem] sm:text-6xl">Next to published measurements</h2>
            <p className="mt-6 max-w-[44ch] text-lg">Our ratings depend on how much a body grows as it moves. Here is ours beside bodies that researchers measured, where we are off included.</p>
            <Link href="/accuracy" className="link mt-6 inline-flex min-h-11 items-center text-lg">See every number and study</Link>
          </div>
          <Comparison rows={4} />
        </div>
      </section>

      <section className="mx-auto flex max-w-[100rem] flex-wrap items-end justify-between gap-8 px-5 py-20 sm:px-8 lg:py-28">
        <div>
          <h2 className="max-w-[16ch] text-5xl sm:text-6xl">Put the test beside your size picker</h2>
          <p className="mt-6 max-w-[52ch] text-lg text-quiet">One button on a product page. It needs a size chart, the fabric and one photo. No 3D scans.</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-7 gap-y-3"><Link href="/stores/demo" className="btn btn-ink">See it on a store page</Link><Link href="/stores" className="link flex min-h-11 items-center">How to add it</Link></div>
      </section>
      </main>
      <Footer />
    </>
  );
}
