import { motion, useSpring, useTransform } from 'framer-motion';
import { useEffect } from 'react';

import { MAX_SELECTION, MIN_SELECTION } from '../engine/index.js';

import { formatNumber } from '../lib/format.js';

/** Animated odometer-style number that rolls to its new value. */
function RollingNumber({ value, className = '' }) {
  // Start at the real value: a spring initialised to 0 would briefly render
  // "0" on remount (and inside the sandboxed preview, which sometimes does not
  // advance animation frames).
  const spring = useSpring(value, { stiffness: 120, damping: 22, mass: 0.6 });
  const display = useTransform(spring, (latest) => formatNumber(Math.round(latest)));

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  return <motion.span className={`tnum ${className}`}>{display}</motion.span>;
}

/** Target / score / remaining readout plus the progress bar. */
export default function ScoreBoard({ game, compact = false }) {
  const { targetNumber, currentScore, remainingScore, progress } = game;

  return (
    <div className="space-y-4">
      <div className={`grid grid-cols-3 gap-2 sm:gap-3 ${compact ? '' : 'sm:gap-4'}`}>
        <div className="surface-flat px-3 py-3 text-center sm:px-4">
          <p className="label">Target</p>
          <p className="stat-value mt-1 text-accent">
            <RollingNumber value={targetNumber ?? 0} />
          </p>
        </div>

        <div className="relative overflow-hidden rounded-xl border border-white/10 bg-gradient-to-br from-white/[0.09] to-white/[0.02] px-3 py-3 text-center sm:px-4">
          <p className="label">Score</p>
          <p className="stat-value mt-1 text-white">
            <RollingNumber value={currentScore} />
          </p>
          <motion.span
            className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-accent/70"
            animate={{ width: `${Math.min(100, (progress ?? 0) * 100)}%` }}
            transition={{ type: 'spring', stiffness: 120, damping: 24 }}
          />
        </div>

        <div className="surface-flat px-3 py-3 text-center sm:px-4">
          <p className="label">Remaining</p>
          <p
            className={`stat-value mt-1 ${
              remainingScore <= MAX_SELECTION ? 'text-rose' : 'text-mint'
            }`}
          >
            <RollingNumber value={remainingScore} />
          </p>
        </div>
      </div>

      {/* Progress indicator */}
      <div>
        <div className="mb-1.5 flex items-baseline justify-between text-xs">
          <span className="label">Progress</span>
          <span className="font-semibold text-slate-300 tnum">
            {Math.min(100, Math.round((progress ?? 0) * 100))}%
          </span>
        </div>
        <div
          className="h-2.5 w-full overflow-hidden rounded-full bg-white/[0.07]"
          role="progressbar"
          aria-valuenow={currentScore}
          aria-valuemin={0}
          aria-valuemax={targetNumber ?? 0}
          aria-label="Progress toward the target"
        >
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-accent-deep via-accent to-accent-soft"
            initial={false}
            animate={{ width: `${Math.min(100, (progress ?? 0) * 100)}%` }}
            transition={{ type: 'spring', stiffness: 110, damping: 22 }}
          />
        </div>
        <p className="mt-1.5 text-[11px] text-slate-500">
          Players add {MIN_SELECTION}–{MAX_SELECTION} per turn. The score can never pass{' '}
          {formatNumber(targetNumber ?? 0)}.
        </p>
      </div>
    </div>
  );
}
