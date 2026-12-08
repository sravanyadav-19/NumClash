import { motion } from 'framer-motion';

import { MAX_SELECTION, MIN_SELECTION } from '../engine/index.js';

const NUMBERS = Array.from(
  { length: MAX_SELECTION - MIN_SELECTION + 1 },
  (_, i) => MIN_SELECTION + i,
);

/**
 * The 1–10 number pad.
 *
 * A number is disabled when it would exceed the remaining score — or when it is
 * simply not this client's turn. Disabling is a courtesy; the engine and the
 * server both reject the same values regardless.
 */
export default function NumberPad({
  remaining = 0,
  disabled = false,
  onSelect,
  pendingNumber = null,
  lockMessage = null,
}) {
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-5 gap-2 sm:gap-2.5">
        {NUMBERS.map((number, index) => {
          const exceeds = number > remaining;
          const isDisabled = disabled || exceeds;
          const isPending = pendingNumber === number;

          return (
            <motion.button
              key={number}
              type="button"
              disabled={isDisabled}
              onClick={() => onSelect?.(number)}
              aria-label={
                exceeds
                  ? `${number} — exceeds the remaining ${remaining}`
                  : `Add ${number}`
              }
              aria-disabled={isDisabled}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: Math.min(index * 0.018, 0.18), type: 'spring', stiffness: 400, damping: 30 }}
              whileHover={isDisabled ? undefined : { y: -3, scale: 1.03 }}
              whileTap={isDisabled ? undefined : { scale: 0.94 }}
              className={`relative flex aspect-square min-h-[52px] flex-col items-center justify-center rounded-xl border font-display text-xl font-bold transition-colors sm:min-h-[64px] sm:text-2xl
                ${
                  exceeds
                    ? 'cursor-not-allowed border-white/[0.05] bg-white/[0.015] text-slate-600'
                    : disabled
                      ? 'cursor-not-allowed border-white/[0.07] bg-white/[0.03] text-slate-500'
                      : 'border-white/15 bg-white/[0.06] text-white hover:border-accent/70 hover:bg-accent/15 hover:text-accent-soft'
                }
                ${isPending ? 'border-accent bg-accent/20 text-accent-soft' : ''}`}
            >
              <span className="tnum">{number}</span>
              {exceeds && (
                <span className="mt-0.5 text-[9px] font-medium uppercase tracking-wide opacity-70">
                  over
                </span>
              )}
              {isPending && (
                <motion.span
                  layoutId="pad-pending"
                  className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-accent"
                />
              )}
            </motion.button>
          );
        })}
      </div>

      {lockMessage ? (
        <p className="text-center text-sm text-slate-400">{lockMessage}</p>
      ) : remaining > 0 && remaining < MAX_SELECTION ? (
        <p className="text-center text-sm text-amber-200/90">
          Only <span className="font-bold tnum">1–{remaining}</span> available — the rest would
          overshoot the target.
        </p>
      ) : null}
    </div>
  );
}
