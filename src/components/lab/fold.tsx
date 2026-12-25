/** Detail that is there for those who want it, one press away. */
export function Fold({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <details className="group border-t-[1.5px] border-ink pt-1">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between text-lg font-semibold">{title} <span aria-hidden className="text-2xl group-open:hidden">+</span><span aria-hidden className="hidden text-2xl group-open:inline">&minus;</span></summary>
      <div className="space-y-10 pt-4">{children}</div>
    </details>
  );
}
