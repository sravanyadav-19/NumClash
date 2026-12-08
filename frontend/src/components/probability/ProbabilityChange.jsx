/**
 * Change since the previous update, in percentage points.
 *
 * Deliberately labelled "pp": a move from 40% to 45% is +5 percentage points,
 * which is +12.5% in relative terms. Showing "+5.4 pp" removes that ambiguity.
 */
export default function ProbabilityChange({ change, muted = false }) {
  if (change === null || change === undefined) {
    return (
      <span className="text-xs text-slate-500" aria-hidden="true">
        First estimate
      </span>
    );
  }

  const rounded = Math.round(change * 10) / 10;

  if (rounded === 0) {
    return (
      <span className="text-xs font-medium text-slate-400 tnum">No change</span>
    );
  }

  const up = rounded > 0;
  const text = `${up ? '+' : '−'}${Math.abs(rounded).toFixed(1)} pp`;

  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-semibold tnum ${
        muted ? 'text-slate-400' : up ? 'text-emerald-300' : 'text-rose-300'
      }`}
    >
      <svg
        viewBox="0 0 24 24"
        className="h-3 w-3"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        {up ? <path d="M12 19V5M5 12l7-7 7 7" /> : <path d="M12 5v14M5 12l7 7 7-7" />}
      </svg>
      {text}
    </span>
  );
}
