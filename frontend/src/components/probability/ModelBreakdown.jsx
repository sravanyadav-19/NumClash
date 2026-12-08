/**
 * The two models behind the combined figure, shown separately so the player can
 * see the estimate is not a single opaque number.
 *
 * The rows are labelled in plain language. A tooltip in the parent panel
 * explains what each model is; this component stays quiet.
 */
function Row({ label, hint, value, tone }) {
  const pct = typeof value === 'number' && Number.isFinite(value) ? value : null;

  return (
    <div className="flex items-baseline justify-between gap-3 py-1">
      <div className="min-w-0">
        <p className="truncate text-xs font-medium text-slate-300">{label}</p>
        <p className="truncate text-[11px] text-slate-500">{hint}</p>
      </div>
      <span className={`shrink-0 text-sm font-semibold tnum ${tone}`}>
        {pct === null ? '—' : `${pct.toFixed(1)}%`}
      </span>
    </div>
  );
}

export default function ModelBreakdown({ probability, muted = false }) {
  if (!probability) return null;
  const dim = muted ? 'opacity-60' : '';

  return (
    <div className={`divide-y divide-white/5 ${dim}`}>
      <Row
        label="Random simulation"
        hint="Every player picking at random"
        value={probability.random}
        tone="text-slate-200"
      />
      <Row
        label="Strategic behavior"
        hint="Based on moves played so far"
        value={probability.strategic}
        tone="text-slate-200"
      />
    </div>
  );
}
