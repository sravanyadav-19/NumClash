import { motion } from 'framer-motion';

/**
 * Horizontal bar showing the combined probability.
 *
 * Accessibility: the bar is decorative. The authoritative value is the number
 * in WinProbabilityPanel, which carries `aria-live` and is read out as a
 * percentage. Contrast is kept above 4.5:1 on the ink background.
 */
export default function ProbabilityMeter({ value = 0, status = 'ready', label }) {
  const clamped = Math.max(0, Math.min(100, value));
  const muted = status === 'updating' || status === 'loading';

  return (
    <div
      className="relative h-2.5 w-full overflow-hidden rounded-full bg-white/10"
      role="presentation"
      aria-hidden="true"
    >
      <motion.div
        className={`absolute inset-y-0 left-0 rounded-full ${
          muted
            ? 'bg-gradient-to-r from-accent/40 to-accent/60'
            : 'bg-gradient-to-r from-accent via-accent to-accent-soft'
        }`}
        initial={false}
        animate={{ width: `${clamped}%`, opacity: muted ? 0.6 : 1 }}
        transition={{ type: 'spring', stiffness: 120, damping: 22 }}
      />
      {label ? (
        <span className="sr-only">{label}</span>
      ) : null}
    </div>
  );
}
