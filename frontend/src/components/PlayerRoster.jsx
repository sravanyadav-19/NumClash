import { AnimatePresence, motion } from 'framer-motion';

import { initialsOf, playerColor } from '../lib/format.js';

/**
 * Player list showing turn order, whose turn it is, per-player move counts and
 * (online) connection state.
 */
export default function PlayerRoster({
  players = [],
  currentPlayerId = null,
  status = 'waiting',
  viewerId = null,
  onRemove = null,
  canRemove = false,
  showStats = true,
  compact = false,
  winnerId = null,
}) {
  const isActiveGame = status === 'active';

  return (
    <ul className="space-y-2" aria-label="Players in turn order">
      <AnimatePresence initial={false}>
        {players.map((player, index) => {
          const isCurrent = isActiveGame && player.playerId === currentPlayerId;
          const color = playerColor(index);
          const isViewer = viewerId === player.playerId;
          const isWinner = winnerId === player.playerId;

          return (
            <motion.li
              key={player.playerId}
              layout
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, x: -12, transition: { duration: 0.15 } }}
              transition={{ type: 'spring', stiffness: 380, damping: 30 }}
              className={`relative flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-colors
                ${
                  isCurrent
                    ? 'border-accent/60 bg-accent/[0.1] shadow-[0_0_0_1px_rgba(245,158,11,0.25)]'
                    : isWinner
                      ? 'border-mint/50 bg-mint/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02]'
                }
                ${!player.connected && isActiveGame ? 'opacity-70' : ''}`}
            >
              {isCurrent && (
                <motion.span
                  layoutId="active-player-glow"
                  transition={{ type: 'spring', stiffness: 400, damping: 32 }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-1 ring-inset ring-accent/50"
                />
              )}

              <span
                className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-xs font-bold ring-1 ${color.bg} ${color.text} ${color.ring}`}
                aria-hidden="true"
              >
                {initialsOf(player.name)}
                {isCurrent && (
                  <span className={`absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ${color.dot} ring-2 ring-ink-800`} />
                )}
              </span>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-sm font-semibold text-slate-100">
                    {player.name}
                  </p>
                  {player.isHost && (
                    <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-300">
                      Host
                    </span>
                  )}
                  {isViewer && (
                    <span className="rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-accent-soft">
                      You
                    </span>
                  )}
                  {isWinner && (
                    <span className="rounded bg-mint/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-mint">
                      Winner
                    </span>
                  )}
                </div>

                {showStats ? (
                  <p className="mt-0.5 flex items-center gap-2 text-[11px] text-slate-400">
                    <span className="tnum">#{player.position + 1} in order</span>
                    {isActiveGame && (
                      <>
                        <span className="text-slate-600">•</span>
                        <span className="tnum">
                          {player.totalMoves} {player.totalMoves === 1 ? 'move' : 'moves'}
                        </span>
                      </>
                    )}
                    {!player.connected && isActiveGame && (
                      <span className="flex items-center gap-1 text-rose">
                        <span className="h-1.5 w-1.5 rounded-full bg-rose" />
                        offline
                      </span>
                    )}
                  </p>
                ) : (
                  <p className="text-[11px] text-slate-400">
                    {player.connected ? 'Ready' : 'Not connected yet'}
                  </p>
                )}

                {!compact && isActiveGame && player.numbersSelected.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {player.numbersSelected.map((n, i) => (
                      <span
                        key={`${player.playerId}-${i}`}
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] tnum ${color.bg} ${color.text}`}
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {isCurrent && (
                <span className="shrink-0 rounded-full bg-accent px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-900">
                  Turn
                </span>
              )}

              {canRemove && onRemove && !player.isHost && (
                <button
                  type="button"
                  onClick={() => onRemove(player.playerId)}
                  aria-label={`Remove ${player.name}`}
                  className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-rose/15 hover:text-rose"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                    <path d="M18 6 6 18M6 6l12 12" />
                  </svg>
                </button>
              )}
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ul>
  );
}
