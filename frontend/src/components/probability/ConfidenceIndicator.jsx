/**
 * How much evidence the strategic model has, and how much work went into the
 * estimate.
 *
 * The label describes the *quantity* of observed moves only. It never claims the
 * model understands a player's intentions — see BEHAVIORAL_LABELS in the shared
 * probability core.
 */

const TONE = {
  very_limited: 'bg-white/5 text-slate-400 border-white/10',
  limited: 'bg-amber-400/10 text-amber-200 border-amber-300/20',
  developing: 'bg-sky-400/10 text-sky-200 border-sky-300/20',
  rich: 'bg-emerald-400/10 text-emerald-200 border-emerald-300/20',
};

export default function ConfidenceIndicator({ confidence, muted = false }) {
  if (!confidence) return null;

  const { behavioralData, behavioralLabel, behavioralMoves, simulationCount } = confidence;
  const tone = TONE[behavioralData] ?? TONE.very_limited;

  return (
    <div className={`space-y-1.5 ${muted ? 'opacity-60' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wide text-slate-500">Behavioral data</span>
        <span
          className={`rounded-md border px-2 py-0.5 text-[11px] font-medium ${tone}`}
          title={`${behavioralMoves} accepted move${behavioralMoves === 1 ? '' : 's'} observed for you`}
        >
          {behavioralLabel}
        </span>
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wide text-slate-500">Simulations</span>
        <span className="text-[11px] text-slate-400 tnum">
          {simulationCount > 0
            ? `${simulationCount.toLocaleString('en-US')} per model`
            : 'not simulated — game over'}
        </span>
      </div>
    </div>
  );
}
