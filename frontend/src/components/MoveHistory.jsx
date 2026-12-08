import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef } from 'react';

import { formatNumber } from '../lib/format.js';

/** Scrolling move log. Newest entry is highlighted and auto-scrolled into view. */
export default function MoveHistory({ moves = [], players = [], maxHeight = '18rem' }) {
  const listRef = useRef(null);

  useEffect(() => {
    const node = listRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: 'smooth' });
  }, [moves.length]);

  const colorFor = (playerId) => {
    const index = players.findIndex((p) => p.playerId === playerId);
    return index >= 0 ? index : 0;
  };

  if (moves.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/10 px-4 py-8 text-center">
        <svg viewBox="0 0 24 24" className="h-6 w-6 text-slate-600" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 8v4l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" />
        </svg>
        <p className="mt-2 text-sm text-slate-500">No moves yet — the first pick starts the game.</p>
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      className="scroll-slim overflow-y-auto pr-1"
      style={{ maxHeight }}
      aria-label="Move history"
    >
      <ol className="space-y-1.5">
        <AnimatePresence initial={false}>
          {moves.map((move, index) => {
            const isLatest = index === moves.length - 1;
            const colorIndex = colorFor(move.playerId);
            const dots = ['bg-amber-400', 'bg-sky-400', 'bg-emerald-400', 'bg-violet-400', 'bg-rose-400', 'bg-teal-400', 'bg-orange-400', 'bg-cyan-400'];
            return (
              <motion.li
                key={move.moveId ?? `${move.playerId}-${move.turnNumber}`}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm ${
                  isLatest ? 'bg-accent/[0.12] ring-1 ring-inset ring-accent/25' : 'bg-white/[0.025]'
                }`}
              >
                <span className="w-6 shrink-0 text-right font-mono text-[11px] text-slate-500 tnum">
                  {move.turnNumber}
                </span>
                <span
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${dots[colorIndex % dots.length]}`}
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1 truncate text-slate-300">{move.playerName}</span>
                <span className="shrink-0 font-mono text-xs font-bold text-accent-soft tnum">
                  +{move.selectedNumber}
                </span>
                <span className="w-14 shrink-0 text-right font-mono text-[11px] text-slate-400 tnum">
                  {formatNumber(move.newScore)}
                </span>
              </motion.li>
            );
          })}
        </AnimatePresence>
      </ol>
    </div>
  );
}

/** Column headers for the history list. */
export function MoveHistoryHeader() {
  return (
    <div className="mb-1.5 flex items-center gap-2.5 px-2.5 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
      <span className="w-6 text-right">#</span>
      <span className="h-1.5 w-1.5" />
      <span className="min-w-0 flex-1">Player</span>
      <span className="shrink-0">Pick</span>
      <span className="w-14 text-right">Score</span>
    </div>
  );
}
