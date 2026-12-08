import { useState } from 'react';
import { motion } from 'framer-motion';

import { MAX_TARGET, PREDEFINED_TARGETS, parseTarget } from '../engine/index.js';

import { formatNumber } from '../lib/format.js';
import { Alert } from './ui/Alert.jsx';

/**
 * Target selection: preset cards + a custom integer.
 *
 * The custom field is validated with the engine's own `parseTarget`, so the
 * setup screen and the server reject exactly the same inputs with exactly the
 * same wording. A locally invalid value can never be submitted.
 */
export default function TargetPicker({
  value,
  onChange,
  disabled = false,
  compact = false,
  label = 'Target number',
  hint,
}) {
  const [mode, setMode] = useState(() =>
    value && !PREDEFINED_TARGETS.includes(value) ? 'custom' : 'preset',
  );
  const [customText, setCustomText] = useState(() =>
    value && !PREDEFINED_TARGETS.includes(value) ? String(value) : '',
  );
  const [customError, setCustomError] = useState(null);

  const pickPreset = (target) => {
    if (disabled) return;
    setMode('preset');
    setCustomError(null);
    onChange(target);
  };

  /**
   * The field keeps exactly what was typed (minus an over-long paste) and the
   * engine decides. Silently rewriting "3.5" to "35" would be worse than
   * rejecting it, so decimals, negatives and letters are reported instead.
   */
  const handleCustom = (raw) => {
    if (disabled) return;
    const text = raw.slice(0, 12);
    setCustomText(text);
    setMode('custom');

    if (text.trim() === '') {
      // Empty is a real input error, not a silent no-op.
      setCustomError('Enter a target number.');
      onChange(null);
      return;
    }

    try {
      const parsed = parseTarget(text);
      setCustomError(null);
      onChange(parsed);
    } catch (error) {
      setCustomError(error.message);
      onChange(null);
    }
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span className="label">{label}</span>
        {hint && <span className="text-xs text-slate-400">{hint}</span>}
      </div>

      <div className={`grid gap-2 ${compact ? 'grid-cols-4' : 'grid-cols-2 sm:grid-cols-4'}`}>
        {PREDEFINED_TARGETS.map((target) => {
          const selected = mode === 'preset' && value === target;
          return (
            <motion.button
              key={target}
              type="button"
              disabled={disabled}
              onClick={() => pickPreset(target)}
              whileTap={disabled ? undefined : { scale: 0.97 }}
              aria-pressed={selected}
              className={`relative overflow-hidden rounded-xl border px-2 py-3 text-center transition-colors
                ${
                  selected
                    ? 'border-accent/70 bg-accent/15 text-white'
                    : 'border-white/10 bg-white/[0.03] text-slate-300 hover:border-white/25 hover:bg-white/[0.06]'
                }
                ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
            >
              <span className="block font-display text-lg font-bold tnum sm:text-xl">
                {formatNumber(target)}
              </span>
              {selected && (
                <motion.span
                  layoutId="target-selected"
                  transition={{ type: 'spring', stiffness: 480, damping: 32 }}
                  className="pointer-events-none absolute inset-0 rounded-xl ring-2 ring-inset ring-accent/80"
                />
              )}
            </motion.button>
          );
        })}
      </div>

      <div>
        <label
          htmlFor="custom-target"
          className={`block cursor-text rounded-xl border px-4 py-3 transition-colors ${
            mode === 'custom'
              ? customError
                ? 'border-rose/60 bg-rose/[0.06]'
                : 'border-accent/60 bg-accent/[0.06]'
              : 'border-white/10 bg-ink-900/60 hover:border-white/20'
          } ${disabled ? 'cursor-not-allowed opacity-60' : ''}`}
        >
          <span className="label block">Custom target</span>
          <div className="mt-1 flex items-center gap-2">
            <input
              id="custom-target"
              type="text"
              inputMode="numeric"
              autoComplete="off"
              disabled={disabled}
              value={customText}
              onFocus={() => setMode('custom')}
              onChange={(event) => handleCustom(event.target.value)}
              onBlur={() => {
                if (mode === 'custom' && customText.trim() === '') {
                  setCustomError('Enter a target number.');
                }
              }}
              placeholder="Any whole number, e.g. 137"
              aria-invalid={Boolean(customError)}
              aria-describedby={customError ? 'custom-target-error' : undefined}
              className="w-full bg-transparent font-display text-lg font-bold text-white placeholder:font-sans placeholder:text-sm placeholder:font-normal placeholder:text-slate-500 focus:outline-none tnum"
            />
            {mode === 'custom' && customText && !customError && (
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0 text-mint" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 13 4 4L19 7" />
              </svg>
            )}
          </div>
        </label>

        {customError && (
          <p id="custom-target-error" role="alert" className="mt-2 text-sm text-rose">
            {customError}
          </p>
        )}
        {mode === 'custom' && customText !== '' && !customError && (
          <p className="mt-2 text-sm text-slate-400">
            Playing to exactly{' '}
            <span className="font-semibold text-accent-soft tnum">{formatNumber(Number(customText))}</span>.
          </p>
        )}
      </div>

      {!compact && (
        <Alert tone="info" className="!px-3 !py-2 text-xs">
          Reach the target <em>exactly</em>. Overshooting is impossible — the number pad locks
          itself to the remaining amount.
        </Alert>
      )}
    </div>
  );
}
