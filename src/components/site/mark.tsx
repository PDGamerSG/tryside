/** A ring printed on cloth, and the same ring once the cloth is pulled. */
export function Mark({ className = "h-6 w-auto" }: { className?: string }) {
  return (
    <svg viewBox="0 0 50 24" className={className} fill="none" stroke="currentColor" aria-hidden>
      <circle cx="10" cy="12" r="7.75" strokeWidth="3.5" />
      <ellipse cx="35.5" cy="12" rx="12.5" ry="6.6" strokeWidth="3.5" />
    </svg>
  );
}
