import { motion } from 'framer-motion';

/**
 * Shown for the brief moment after a page reload while the stored room session
 * is handed back to the server. Prevents a confusing flash of the landing page
 * for a player who is still in an online game.
 */
export default function Restoring() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        className="relative flex h-16 w-16 items-center justify-center"
      >
        <span className="absolute h-16 w-16 rounded-full border-2 border-white/10" />
        <motion.span
          className="absolute h-16 w-16 rounded-full border-2 border-transparent border-t-accent"
          animate={{ rotate: 360 }}
          transition={{ duration: 1.1, repeat: Infinity, ease: 'linear' }}
        />
        <span className="h-2 w-2 rounded-full bg-accent" />
      </motion.div>

      <motion.p
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15 }}
        className="mt-5 font-display text-lg font-semibold text-white"
      >
        Rejoining your game…
      </motion.p>
      <p className="mt-1 text-sm text-slate-400">
        Restoring your seat, the score and the move history.
      </p>
    </div>
  );
}
