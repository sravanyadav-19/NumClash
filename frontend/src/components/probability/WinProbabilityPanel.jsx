import { AnimatePresence, motion } from 'framer-motion';
import { useId, useState } from 'react';

import ConfidenceIndicator from './ConfidenceIndicator.jsx';
import ModelBreakdown from './ModelBreakdown.jsx';
import ProbabilityChange from './ProbabilityChange.jsx';
import ProbabilityMeter from './ProbabilityMeter.jsx';

/**
 * "My Win Probability" panel.
 *
 * Shows only the authenticated player's own figure, delivered on a private
 * channel. There is no prop that could carry another player's value, which is
 * the point: privacy is enforced on the server, and this component has no way
 * to display anything else.
 *
 * States: loading · ready · updating (previous value stays visible) · failed
 * (last valid value stays, with a small note) · completed (frozen, real winner).
 */
const STATE_NOTE = {
  loading: 'Calculating…',
  updating: 'Recalculating…',
  failed: 'Could not update — showing the last valid estimate.',
};

export default function WinProbabilityPanel({ status, payload, error }) {
  const [showInfo, setShowInfo] = useState(false);
  const infoId = useId();

  const combined = payload?.probability?.combined ?? null;
  const muted = status === 'loading' || status === 'updating';
  const completed = status === 'completed' || payload?.completed === true;
  const hasValue = combined !== null;

  return (
    <section
      className="surface p-5 sm:p-6"
      aria-labelledby={`${infoId}-title`}
      data-testid="win-probability-panel"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <h2
            id={`${infoId}-title`}
            className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400"
          >
            My Win Probability
          </h2>
          <button
            type="button"
            onClick={() => setShowInfo((open) => !open)}
            aria-expanded={showInfo}
            aria-controls={infoId}
            aria-label="What does this estimate mean?"
            className="rounded-full p-0.5 text-slate-500 transition-colors hover:text-slate-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
            </svg>
          </button>
        </div>

        <span
          className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${
            completed ? 'bg-white/10 text-slate-300' : 'bg-accent/10 text-accent-soft'
          }`}
        >
          {completed ? 'Final' : 'Estimate'}
        </span>
      </div>

      <AnimatePresence initial={false}>
        {showInfo && (
          <motion.p
            id={infoId}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.18 }}
            className="overflow-hidden text-[11px] leading-relaxed text-slate-400"
          >
            <span className="mt-2 block rounded-lg border border-white/10 bg-white/[0.03] p-2.5">
              Your win probability is an estimate based on two simulation models: random legal
              moves, and the move patterns observed in this game. It updates after every valid
              move. It is not a guarantee of the final result, and it is less reliable while few
              moves have been observed.
            </span>
          </motion.p>
        )}
      </AnimatePresence>

      {/* ---------------- value ---------------- */}
      <div className="mt-3 flex items-end justify-between gap-3">
        <div className="min-w-0">
          {hasValue ? (
            <motion.p
              key={combined.toFixed(1)}
              initial={{ opacity: 0.55, y: 2 }}
              animate={{ opacity: muted ? 0.75 : 1, y: 0 }}
              transition={{ duration: 0.22 }}
              className="font-display text-4xl font-bold leading-none text-white tnum"
              aria-live="polite"
              aria-atomic="true"
            >
              {combined.toFixed(1)}
              <span className="ml-0.5 text-2xl font-semibold text-slate-400">%</span>
            </motion.p>
          ) : (
            <div className="h-9 w-24 animate-pulse rounded-md bg-white/10" aria-label="Calculating" />
          )}
        </div>

        <div className="flex flex-col items-end gap-1">
          {hasValue && <ProbabilityChange change={payload?.change} muted={muted} />}
          {STATE_NOTE[status] && (
            <span className="text-[11px] text-slate-500" role="status">
              {STATE_NOTE[status]}
            </span>
          )}
          {status === 'failed' && error && (
            <span className="max-w-[11rem] text-right text-[11px] text-rose-300">{error}</span>
          )}
        </div>
      </div>

      <div className="mt-3">
        <ProbabilityMeter
          value={combined ?? 0}
          status={status}
          label={hasValue ? `${combined.toFixed(1)} percent` : 'Calculating'}
        />
      </div>

      {completed && payload?.winnerId && (
        <p className="mt-3 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5 text-[11px] text-slate-300">
          Game over — this figure is final.
        </p>
      )}

      {status === 'failed' && hasValue && (
        <p className="mt-3 rounded-lg border border-rose-300/20 bg-rose-400/5 px-2.5 py-1.5 text-[11px] text-rose-200">
          Keeping the last valid estimate.
        </p>
      )}

      {/* ---------------- breakdown ---------------- */}
      <div className="mt-3 border-t border-white/5 pt-2">
        <ModelBreakdown probability={payload?.probability} muted={muted} />
      </div>

      <div className="mt-2 border-t border-white/5 pt-2">
        <ConfidenceIndicator confidence={payload?.confidence} muted={muted} />
      </div>

      {!hasValue && status !== 'loading' && (
        <p className="mt-2 text-[11px] text-slate-500">
          {status === 'failed'
            ? 'Win probability is unavailable right now.'
            : 'Updates after the first move.'}
        </p>
      )}
    </section>
  );
}
