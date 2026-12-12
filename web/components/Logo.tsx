/** DocChat mark: a page with a folded corner, two lines of text, and one line run through a
 *  highlighter, the way you'd mark the sentence an answer came from. */
export function Mark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true" focusable="false">
      <path d="M7 3.5h12.5L26 10v17.5a1.5 1.5 0 0 1-1.5 1.5h-17A1.5 1.5 0 0 1 6 27.5v-22.5A1.5 1.5 0 0 1 7.5 3.5Z" fill="#fff" stroke="#1d2427" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M19.5 3.5V9a1 1 0 0 0 1 1H26" fill="none" stroke="#1d2427" strokeWidth="1.8" strokeLinejoin="round" />
      <path d="M10 13.5h8" stroke="#1d2427" strokeWidth="1.8" strokeLinecap="round" />
      <rect x="8.6" y="16.6" width="14.8" height="4.8" rx="1" fill="#f6e7a8" />
      <path d="M10 19h12" stroke="#1f5f56" strokeWidth="2.2" strokeLinecap="round" />
      <path d="M10 24.5h6" stroke="#1d2427" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 ${className}`}>
      <Mark />
      <span className="font-serif text-[1.35rem] leading-none tracking-tight text-ink">
        Doc<span className="text-verdigris">Chat</span>
      </span>
    </span>
  );
}
