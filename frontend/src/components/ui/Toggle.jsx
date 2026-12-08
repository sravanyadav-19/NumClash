import { motion } from 'framer-motion';

/** Two-option segmented control (used for Local / Online mode). */
export default function SegmentedControl({ options, value, onChange, name, className = '' }) {
  return (
    <div
      role="radiogroup"
      aria-label={name}
      className={`grid gap-1 rounded-xl border border-white/10 bg-ink-900/60 p-1 ${className}`}
      style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            onClick={() => onChange(option.value)}
            className={`relative rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors ${
              selected ? 'text-ink-900' : 'text-slate-300 hover:text-white'
            }`}
          >
            {selected && (
              <motion.span
                layoutId={`segmented-${name}`}
                transition={{ type: 'spring', stiffness: 500, damping: 34 }}
                className="absolute inset-0 rounded-lg bg-accent"
              />
            )}
            <span className="relative z-10 flex items-center justify-center gap-2">
              {option.icon}
              {option.label}
            </span>
          </button>
        );
      })}
    </div>
  );
}
