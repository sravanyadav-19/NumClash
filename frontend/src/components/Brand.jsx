/** Small wordmark used in the header of every screen. */
export default function Brand({ onClick, showDot = true }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex items-center gap-2.5 rounded-lg py-1 pr-2 transition-opacity hover:opacity-90"
      aria-label="NumClash home"
    >
      <span className="relative flex h-8 w-8 items-center justify-center rounded-lg border border-accent/40 bg-accent/10">
        <span className="absolute h-4 w-4 rounded-full border-2 border-accent/70" />
        <span className="h-1.5 w-1.5 rounded-full bg-accent" />
      </span>
      <span className="font-display text-sm font-bold tracking-tight text-white sm:text-base">
        Num<span className="text-accent">Clash</span>
      </span>
      {showDot && <span className="h-1 w-1 rounded-full bg-mint" />}
    </button>
  );
}
