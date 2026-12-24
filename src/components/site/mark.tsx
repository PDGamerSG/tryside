/** The quartered disc engineers stick on cars before a crash test. */
export function Mark({ className = "size-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden>
      <circle cx="16" cy="16" r="15" fill="#fff" />
      <path d="M16 16V1a15 15 0 0 1 15 15zM16 16v15A15 15 0 0 1 1 16z" fill="#000" />
      <circle cx="16" cy="16" r="14.25" fill="none" stroke="#000" strokeWidth="1.5" />
    </svg>
  );
}
