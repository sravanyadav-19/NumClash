import { motion } from 'framer-motion';

import { MAX_SELECTION, MIN_SELECTION } from '../engine/index.js';

import Button from '../components/ui/Button.jsx';

const FEATURES = [
  {
    title: 'Take turns',
    body: `Each player adds ${MIN_SELECTION}–${MAX_SELECTION} to one shared score.`,
    icon: 'M17 20h5v-2a3 3 0 0 0-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.29-.36-1.86M7 20H2v-2a3 3 0 0 1 5.36-1.86M7 20v-2c0-.66.13-1.29.36-1.86m0 0a5 5 0 0 1 9.28 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm6 3a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM7 10a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
  },
  {
    title: 'Never overshoot',
    body: 'Pick a number bigger than what is left and it is simply locked out.',
    icon: 'M18 6 6 18M6 6l12 12',
  },
  {
    title: 'Land exactly',
    body: 'The first move that makes the score equal the target wins instantly.',
    icon: 'M21 21l-4.35-4.35M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14Zm0-11v4l2.5 2.5',
  },
];

export default function Landing({ onPlayLocal, onPlayOnline, onHowToPlay }) {
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-center">
      {/* Hero */}
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="mt-4 text-center sm:mt-8"
      >
        <span className="chip mx-auto">
          <span className="h-1.5 w-1.5 rounded-full bg-mint" />
          Two modes · up to any number of players
        </span>

        <h1 className="mt-5 font-display text-5xl font-bold leading-[1.02] tracking-tight sm:text-6xl md:text-7xl">
          Num
          <span className="relative inline-block bg-gradient-to-br from-accent-soft via-accent to-accent-deep bg-clip-text text-transparent">
            Clash
            <motion.span
              className="absolute -bottom-1 left-0 h-[3px] w-full rounded-full bg-gradient-to-r from-transparent via-accent to-transparent"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ delay: 0.45, duration: 0.6 }}
            />
          </span>
        </h1>

        <p className="mx-auto mt-5 max-w-xl text-balance text-base leading-relaxed text-slate-300 sm:text-lg">
          A turn-based race to an exact total. Players alternate adding{' '}
          <span className="font-semibold text-white">
            {MIN_SELECTION}–{MAX_SELECTION}
          </span>{' '}
          to a shared score — the first to land <em className="not-italic font-semibold text-accent">exactly</em> on
          the target wins. One number over and the win is gone.
        </p>
      </motion.div>

      {/* Primary actions */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.15, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
        className="mt-9 grid w-full max-w-xl gap-3 sm:grid-cols-2"
      >
        <Button onClick={onPlayLocal} size="lg" className="h-14 w-full">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M17 20h5v-2a3 3 0 0 0-5.36-1.86M17 20H7m10 0v-2c0-.66-.13-1.29-.36-1.86M7 20H2v-2a3 3 0 0 1 5.36-1.86M7 20v-2c0-.66.13-1.29.36-1.86m0 0a5 5 0 0 1 9.28 0M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
          </svg>
          Play Local
        </Button>

        <Button onClick={onPlayOnline} variant="secondary" size="lg" className="h-14 w-full">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3.6 9h16.8M3.6 15h16.8M12 3a15 15 0 0 1 0 18 15 15 0 0 1 0-18Z" />
          </svg>
          Play Online
        </Button>
      </motion.div>

      <button
        type="button"
        onClick={onHowToPlay}
        className="mt-4 inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-400 transition-colors hover:text-white"
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9" />
          <path d="M9.1 9a3 3 0 1 1 4.2 2.7c-.8.4-1.3 1.2-1.3 2.1v.2M12 17h.01" />
        </svg>
        How to Play
      </button>

      {/* Feature trio */}
      <div className="mt-12 grid w-full gap-3 sm:grid-cols-3">
        {FEATURES.map((feature, index) => (
          <motion.div
            key={feature.title}
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.28 + index * 0.08, duration: 0.45 }}
            className="surface-flat p-4"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5 text-accent" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={feature.icon} />
            </svg>
            <h3 className="mt-2.5 font-display text-sm font-bold text-white">{feature.title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{feature.body}</p>
          </motion.div>
        ))}
      </div>

      <p className="mt-10 text-center text-xs text-slate-500">
        No sign-up. Local games run entirely in your browser; online games sync through a
        real-time server that validates every move.
      </p>
    </div>
  );
}
