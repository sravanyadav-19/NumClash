import { motion, AnimatePresence } from 'framer-motion';

import { playerColor } from '../lib/format.js';

/**
 * The single most important piece of state on a shared device: whose turn it
 * is. Large, high-contrast, and announced to screen readers.
 */
export default function TurnBanner({
  player,
  index = 0,
  isMine = false,
  isOnline = false,
  disconnected = false,
  remaining = 0,
}) {
  if (!player) return null;
  const color = playerColor(index);

  return (
    <div aria-live="polite" className="relative">
      <AnimatePresence mode="wait">
        <motion.div
          key={player.playerId}
          initial={{ opacity: 0, y: 10, scale: 0.99 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -10, scale: 0.99 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          className={`relative overflow-hidden rounded-2xl border px-4 py-4 sm:px-5 ${
            isMine
              ? 'border-accent/50 bg-accent/[0.1]'
              : 'border-white/[0.12] bg-white/[0.045]'
          }`}
        >
          <div className="flex items-center gap-3">
            <span className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-sm font-bold ring-1 ${color.bg} ${color.text} ${color.ring}`}>
              {index + 1}
              {isMine && (
                <span className={`absolute inset-0 animate-pulseRing rounded-xl border-2 ${color.text}`} style={{ borderColor: 'currentColor' }} />
              )}
            </span>

            <div className="min-w-0 flex-1">
              <p className="label flex items-center gap-2">
                {!isOnline ? 'Now playing' : isMine ? 'Your turn' : 'Waiting'}
                {disconnected && (
                  <span className="rounded bg-rose/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-rose">
                    Offline
                  </span>
                )}
              </p>
              <p className="truncate font-display text-xl font-bold text-white sm:text-2xl">
                {player.name}
              </p>
            </div>

            <div className="shrink-0 text-right">
              <p className="label">Add up to</p>
              <p className="font-display text-2xl font-bold text-accent tnum">{remaining}</p>
            </div>
          </div>

          <p className="mt-2.5 text-xs text-slate-400">
            {disconnected
              ? 'This player is disconnected. Their turn is held — it will not be skipped.'
              : isMine
                ? 'Pick a number from 1 to 10 to add to the shared score.'
                : isOnline
                  ? `Waiting for ${player.name} to pick a number.`
                  : `Pass the device to ${player.name}.`}
          </p>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
