import { motion } from 'framer-motion';

import { MAX_SELECTION, MIN_SELECTION, PREDEFINED_TARGETS } from '../engine/index.js';

import Button from '../components/ui/Button.jsx';

const STEPS = [
  {
    title: 'Set the target',
    body: `The host picks a target — one of the presets (${PREDEFINED_TARGETS.join(', ')}) or any whole number they like.`,
  },
  {
    title: 'Take turns in order',
    body: 'Players act in a fixed order. On your turn you choose exactly one number from 1 to 10 and it is added to the shared score.',
  },
  {
    title: 'Stay under the target',
    body: 'You can never push the score past the target. If only 3 points remain, the buttons 4–10 lock automatically.',
  },
  {
    title: 'Land on it exactly',
    body: 'The moment the score equals the target, that player wins and the game ends. There is no second place and no tie.',
  },
];

const EXAMPLES = [
  { target: 100, score: 97, allowed: '1, 2, 3' },
  { target: 100, score: 95, allowed: '1 – 5' },
  { target: 50, score: 50, allowed: 'Game over' },
];

export default function HowToPlay({ onClose }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-ink-900/80 p-0 backdrop-blur-sm sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-labelledby="how-to-play-title"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 40, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 40 }}
        transition={{ type: 'spring', stiffness: 320, damping: 32 }}
        onClick={(event) => event.stopPropagation()}
        className="max-h-[92vh] w-full max-w-lg overflow-y-auto scroll-slim rounded-t-3xl border border-white/10 bg-ink-800 p-5 shadow-card sm:rounded-2xl sm:p-7"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="how-to-play-title" className="font-display text-2xl font-bold text-white">
              How to Play
            </h2>
            <p className="mt-1 text-sm text-slate-400">
              Reach the target exactly. {MIN_SELECTION}–{MAX_SELECTION} per turn.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>

        <ol className="mt-5 space-y-3">
          {STEPS.map((step, index) => (
            <li key={step.title} className="flex gap-3">
              <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent/15 font-display text-sm font-bold text-accent">
                {index + 1}
              </span>
              <div>
                <p className="text-sm font-semibold text-white">{step.title}</p>
                <p className="mt-0.5 text-sm leading-relaxed text-slate-400">{step.body}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-6 rounded-xl border border-white/10 bg-white/[0.03] p-4">
          <p className="label">Exact-target examples</p>
          <table className="mt-2 w-full text-sm">
            <thead>
              <tr className="text-left text-[11px] uppercase tracking-wide text-slate-500">
                <th className="pb-1.5 font-semibold">Target</th>
                <th className="pb-1.5 font-semibold">Score</th>
                <th className="pb-1.5 text-right font-semibold">Selectable</th>
              </tr>
            </thead>
            <tbody className="text-slate-300">
              {EXAMPLES.map((row) => (
                <tr key={`${row.target}-${row.score}`} className="border-t border-white/[0.06]">
                  <td className="py-1.5 font-mono tnum">{row.target}</td>
                  <td className="py-1.5 font-mono tnum">{row.score}</td>
                  <td className="py-1.5 text-right font-semibold text-accent-soft tnum">{row.allowed}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="mt-5 space-y-2 text-sm text-slate-400">
          <p>
            <span className="font-semibold text-slate-200">Online:</span> the host creates a room
            and shares the 6-character code. Everyone else joins with that code and a name. Every
            move is checked by the server, so nobody can cheat.
          </p>
          <p>
            <span className="font-semibold text-slate-200">Disconnects:</span> if someone drops,
            their turn is held — never skipped — and they can rejoin the same room with the same
            code to continue where they left off.
          </p>
        </div>

        <Button onClick={onClose} className="mt-6 w-full">
          Got it
        </Button>
      </motion.div>
    </div>
  );
}
