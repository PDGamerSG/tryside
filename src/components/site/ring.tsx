import type { Verdict } from "@/contracts";

/** The result of a test, drawn as what the printed ring did: stayed round, turned oval, or broke. */
export function Ring({ verdict, className = "h-4 w-7" }: { verdict: Verdict; className?: string }) {
  const bad = verdict === "tight" || verdict === "fail";
  const shape = { good: [7, 7, 1.6], snug: [9, 6.4, 1.8], tight: [12, 5.4, 2.6], fail: [13, 5, 3] }[verdict];
  return (
    <svg viewBox="0 0 30 17" className={className} fill="none" stroke={bad ? "var(--color-strain)" : "currentColor"} aria-hidden>
      <ellipse cx="15" cy="8.5" rx={shape[0]} ry={shape[1]} strokeWidth={shape[2]} opacity={verdict === "good" ? 0.55 : 1} strokeDasharray={verdict === "fail" ? "9 4.4" : undefined} strokeDashoffset={verdict === "fail" ? 4 : undefined} />
    </svg>
  );
}
