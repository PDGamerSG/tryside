import clsx from "clsx";
import Link from "next/link";
import { Mark } from "./mark";

/** `full` lines the logo up with the test page, which uses the whole window. */
export function Header({ full = false, className }: { full?: boolean; className?: string }) {
  return (
    <header className={clsx("mx-auto flex h-16 w-full items-center justify-between gap-4 px-5 sm:px-8", !full && "max-w-[100rem]", className)}>
      <Link href="/" className="display flex items-center gap-2.5 text-[1.45rem]"><Mark /> Tryside</Link>
      <nav className="-mr-3 flex items-center whitespace-nowrap text-[0.95rem] font-semibold">
        <Link href="/#garments" className="px-2.5 py-2 underline-offset-4 sm:px-3 hover:underline">Garments</Link>
        <Link href="/stores" className="px-2.5 py-2 underline-offset-4 sm:px-3 hover:underline">For stores</Link>
      </nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="bg-ink text-paper">
      <div className="mx-auto flex max-w-[100rem] flex-wrap items-end justify-between gap-x-12 gap-y-8 px-5 py-12 sm:px-8">
        <div>
          <p className="display flex items-center gap-3 text-3xl"><Mark className="h-8 w-auto" /> Tryside</p>
          <p className="mt-4 max-w-[52ch] text-white/75">Ratings compare each size with how your body changes shape as it moves. They are estimates, not a guarantee of fit.</p>
        </div>
        <div className="flex gap-6 font-semibold">
          <Link href="/privacy" className="underline-offset-4 hover:underline">Privacy</Link>
          <Link href="/stores" className="underline-offset-4 hover:underline">For stores</Link>
          <a href="https://github.com/PDGamerSG/tryside" className="underline-offset-4 hover:underline">Source code</a>
        </div>
      </div>
    </footer>
  );
}
