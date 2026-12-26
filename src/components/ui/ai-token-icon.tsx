/** AI token: a coin with a spark, drawn with the same thin line as the wallet icon beside it. */
export function AiTokenIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden className={className}>
      <path d="M20.2 8.2A9 9 0 1 1 15.8 3.8" />
      <path d="M12 7.5c.5 2.7 1.8 4 4.5 4.5-2.7.5-4 1.8-4.5 4.5-.5-2.7-1.8-4-4.5-4.5 2.7-.5 4-1.8 4.5-4.5Z" fill="currentColor" strokeWidth={1.2} />
      <path d="M19.5 3.2v2.6M18.2 4.5h2.6" strokeWidth={1.6} />
    </svg>
  );
}
