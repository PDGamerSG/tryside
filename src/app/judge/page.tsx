import type { Metadata } from "next";
import Link from "next/link";
import { Footer, Header } from "@/components/site/chrome";
import { recorded } from "@/lib/recorded";

export const metadata: Metadata = { title: "Three things to try in three minutes", robots: { index: false } };

/** For someone who has to understand Tryside quickly. The try-on step is listed only once there is a real one to see. */
export default function Judge() {
  const steps = [
    { title: "Buy a pair of jeans", text: "On the store page, press “Can I sit down in it?” and tap the size you usually wear, for example M. This jean runs small, so we often advise the next size up. Press Choose, and the store selects the size we advised.", href: "/stores/demo", link: "Open the store page" },
    { title: "Watch one size fail", text: "M sits down, and red rings show where it pulls. L stands beside it, or on a phone behind “Compare L”. Then try Climb, or another fabric under “Same cut, other fabric”.", href: "/test/rigid-jean-f", link: "Open the test" },
    ...(recorded("rigid-jean-f") ? [{ title: "See how it looks", text: "Beside the dummies stands a real try-on by Clothsy AI, recorded with its time. The picture is the same for every size, which is why the test exists.", href: "/test/rigid-jean-f", link: "Open the try-on" }] : []),
    { title: "See where we are wrong", text: "Our moving body next to published measurements of real ones, with the gaps, and what nobody has tested yet.", href: "/accuracy", link: "Open the accuracy page" },
  ];
  return (
    <>
      <div className="bg-ground">
        <Header />
        <div className="mx-auto max-w-[100rem] px-5 pb-16 pt-12 sm:px-8">
          <h1 className="max-w-[16ch] text-[clamp(2.5rem,6vw,5.2rem)] leading-[0.92]">{steps.length === 4 ? "Four" : "Three"} things to try in three minutes</h1>
          <p className="mt-6 max-w-[52ch] text-lg sm:text-xl">No account, no photo and no tape measure needed. The movement test runs in your browser.</p>
        </div>
      </div>
      <main className="mx-auto max-w-[100rem] px-5 py-14 sm:px-8 lg:py-20">
        <ol className="border-t-[1.5px] border-ink">
          {steps.map((s, i) => (
            <li key={s.title} className="grid items-baseline gap-x-10 gap-y-3 border-b border-rule py-8 lg:grid-cols-[4rem_1fr_1.3fr_15rem]">
              <span aria-hidden className="display text-5xl">{i + 1}</span>
              <h2 className="text-3xl">{s.title}</h2>
              <p className="max-w-[56ch] text-lg text-quiet">{s.text}</p>
              <Link href={s.href} className="btn btn-ink justify-self-start">{s.link}</Link>
            </li>
          ))}
        </ol>
        <p className="mt-10 text-lg">What each of our claims rests on: <a href="https://github.com/PDGamerSG/tryside/blob/main/docs/claims.md" className="link">the evidence, claim by claim</a>.</p>
      </main>
      <Footer />
    </>
  );
}
