import Image from "next/image";
import Link from "next/link";
import { Footer, Header } from "@/components/site/chrome";
import { HeroStage } from "@/components/site/hero-stage";
import { PreloadTest } from "@/components/site/preload";
import { getFabric } from "@/fit/fabrics";
import { GARMENTS, getGarment } from "@/lib/catalog";

const price = (cents = 0, currency = "USD") => new Intl.NumberFormat("en-US", { style: "currency", currency, maximumFractionDigits: 0 }).format(cents / 100);

export default function Home() {
  return (
    <>
      <PreloadTest garment={getGarment("rigid-jean-f")!} />
      <div className="flex min-h-svh flex-col bg-signal">
        <Header />
        <main className="mx-auto grid w-full max-w-[88rem] flex-1 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="flex flex-col justify-center px-5 pb-6 pt-8 sm:px-8">
            <h1 className="text-[clamp(3rem,8.2vw,7.6rem)] leading-[0.9]">Can you sit down in it?</h1>
            <p className="mt-6 max-w-[44ch] text-lg sm:text-xl">
              Clothes that look right standing still can pinch, pull or ride up once you move. Tryside tests every size through five moves on a body with your measurements, then shows the garment on your own photo.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="#garments" className="btn btn-ink">Test a garment</Link>
              <Link href="/test/new" className="btn btn-line">Use my own photo</Link>
            </div>
          </div>
          <HeroStage />
        </main>
      </div>

      <section id="garments" className="mx-auto max-w-[88rem] px-5 py-20 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-5">
          <h2 className="text-4xl sm:text-5xl">Pick something to test</h2>
          <Link href="/test/new" className="btn btn-signal">Use my own garment photo</Link>
        </div>
        <ul className="mt-10 grid grid-cols-2 gap-x-4 gap-y-10 md:grid-cols-3 lg:grid-cols-4">
          {GARMENTS.map((g) => (
            <li key={g.id}>
              <Link href={`/test/${g.id}`} className="group block">
                <div className="relative aspect-[4/5] overflow-hidden rounded-2xl bg-chalk">
                  <Image src={g.imageUrl} alt={g.title} fill sizes="(min-width: 64rem) 22vw, 48vw" className="object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]" />
                </div>
                <h3 className="mt-3 text-lg leading-snug">{g.title}</h3>
                <p className="mt-1 text-quiet">{getFabric(g.fabricId)?.label}, {price(g.priceCents, g.currency)}</p>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <section className="bg-chalk">
        <div className="mx-auto grid max-w-[88rem] gap-12 px-5 py-20 sm:px-8 lg:grid-cols-[1fr_1.4fr]">
          <h2 className="text-4xl sm:text-5xl">How a garment gets its rating</h2>
          <ol className="space-y-8 text-lg">
            <li><h3 className="text-2xl">Your body, by tape measure</h3><p className="mt-2 max-w-[60ch] text-quiet">The 3D person is reshaped until a virtual tape reads your height, chest, waist and hip.</p></li>
            <li><h3 className="text-2xl">The real size chart, as cloth</h3><p className="mt-2 max-w-[60ch] text-quiet">Each size is built from the garment&apos;s own measurements and its fabric&apos;s stretch, then simulated through walking, sitting, reaching, bending and climbing.</p></li>
            <li><h3 className="text-2xl">A clear answer, or an honest one</h3><p className="mt-2 max-w-[60ch] text-quiet">You see where cloth is stretched past comfort and how far the hem rides up. When two sizes are too close to call, it says so.</p></li>
          </ol>
        </div>
      </section>
      <Footer />
    </>
  );
}
