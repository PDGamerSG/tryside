import clsx from "clsx";
import Link from "next/link";
import { Mark } from "./mark";

/** `full` lines the logo up with the test page, which uses the whole window. */
export function Header({ full = false }: { full?: boolean }) {
  return (
    <header className={clsx("mx-auto flex h-16 w-full items-center justify-between gap-4 px-5 sm:px-8", !full && "max-w-[88rem]")}>
      <Link href="/" className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight [font-variation-settings:'wdth'_118]">
        <Mark /> Tryside
      </Link>
      <nav className="flex items-center gap-1 text-[0.95rem] font-semibold">
        <Link href="/#garments" className="rounded-full px-3 py-2 hover:bg-black/8">Garments</Link>
        <Link href="/stores" className="rounded-full px-3 py-2 hover:bg-black/8">For stores</Link>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="bg-ink text-paper">
      <div className="mx-auto flex max-w-[88rem] flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-10 text-[0.95rem] sm:px-8">
        <p className="max-w-[46ch] text-white/75">Ratings compare each size with how your body changes shape as it moves. They are estimates, not a guarantee of fit.</p>
        <div className="flex gap-6 font-semibold">
          <Link href="/privacy" className="underline-offset-4 hover:underline">Privacy</Link>
          <Link href="/stores" className="underline-offset-4 hover:underline">For stores</Link>
          <a href="https://github.com/PDGamerSG/tryside" className="underline-offset-4 hover:underline">Source code</a>
        </div>
      </div>
    </footer>
  );
}
