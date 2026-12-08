import { AnimatePresence, motion } from 'framer-motion';

const TONES = {
  error: {
    wrap: 'border-rose/40 bg-rose/10 text-rose-100',
    icon: 'text-rose',
    glyph: 'M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z',
  },
  warning: {
    wrap: 'border-accent/40 bg-accent/10 text-amber-100',
    icon: 'text-accent',
    glyph: 'M12 9v4m0 4h.01M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z',
  },
  info: {
    wrap: 'border-sky/35 bg-sky/10 text-sky-100',
    icon: 'text-sky',
    glyph: 'M12 16v-4m0-4h.01M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  },
  success: {
    wrap: 'border-mint/35 bg-mint/10 text-emerald-100',
    icon: 'text-mint',
    glyph: 'm9 12 2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z',
  },
};

/** Inline message banner with a matching icon and tone. */
export function Alert({ tone = 'error', title, children, className = '', onDismiss }) {
  const style = TONES[tone] ?? TONES.error;
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${style.wrap} ${className}`}
    >
      <svg viewBox="0 0 24 24" className={`mt-0.5 h-4 w-4 shrink-0 ${style.icon}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={style.glyph} />
      </svg>
      <div className="min-w-0 flex-1">
        {title && <p className="font-semibold">{title}</p>}
        {children && <div className={title ? 'mt-0.5 opacity-90' : ''}>{children}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="-mr-1 -mt-1 rounded-md p-1 opacity-60 transition-opacity hover:opacity-100"
        >
          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M18 6 6 18M6 6l12 12" strokeLinecap="round" />
          </svg>
        </button>
      )}
    </div>
  );
}

/** Animated presence wrapper so banners slide in rather than pop. */
export function AlertSlot({ children, className = '' }) {
  return (
    <AnimatePresence initial={false}>
      {children ? (
        <motion.div
          initial={{ opacity: 0, y: -6, height: 0 }}
          animate={{ opacity: 1, y: 0, height: 'auto' }}
          exit={{ opacity: 0, y: -6, height: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className={className}
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
