import { useState } from 'react';
import { motion } from 'framer-motion';

/**
 * Room code display with a copy affordance.
 *
 * Falls back to a hidden textarea + execCommand when the Clipboard API is
 * unavailable (it is blocked in some sandboxed iframes), so the copy button
 * never silently does nothing.
 */
export default function RoomCode({ code, className = '' }) {
  const [copied, setCopied] = useState(false);
  const [failed, setFailed] = useState(false);

  const copy = async () => {
    setFailed(false);
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      try {
        const area = document.createElement('textarea');
        area.value = code;
        area.setAttribute('readonly', '');
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        ok = document.execCommand('copy');
        document.body.removeChild(area);
      } catch {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } else {
      setFailed(true);
      setTimeout(() => setFailed(false), 3000);
    }
  };

  return (
    <div className={className}>
      <p className="label">Room code</p>
      <div className="mt-2 flex items-stretch gap-2">
        <div className="flex flex-1 items-center justify-center rounded-xl border border-accent/30 bg-accent/[0.08] px-3 py-3">
          <span
            className="font-mono text-2xl font-bold tracking-[0.3em] text-accent-soft sm:text-3xl"
            aria-label={`Room code ${code.split('').join(' ')}`}
          >
            {code}
          </span>
        </div>
        <motion.button
          type="button"
          onClick={copy}
          whileTap={{ scale: 0.95 }}
          className={`flex shrink-0 flex-col items-center justify-center gap-1 rounded-xl border px-3 text-[11px] font-semibold transition-colors sm:px-4 ${
            copied
              ? 'border-mint/50 bg-mint/15 text-mint'
              : failed
                ? 'border-rose/50 bg-rose/15 text-rose'
                : 'border-white/15 bg-white/[0.06] text-slate-200 hover:border-white/30 hover:bg-white/[0.1]'
          }`}
          aria-live="polite"
        >
          {copied ? (
            <>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m5 13 4 4L19 7" />
              </svg>
              Copied
            </>
          ) : (
            <>
              <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="9" y="9" width="12" height="12" rx="2" />
                <path d="M5 15V5a2 2 0 0 1 2-2h10" />
              </svg>
              Copy
            </>
          )}
        </motion.button>
      </div>
      {failed && (
        <p className="mt-2 text-xs text-rose">
          Copying is blocked in this browser — select the code and copy it manually.
        </p>
      )}
      <p className="mt-2 text-xs text-slate-400">
        Share this code with friends. They open Play Online → Join Room and enter it.
      </p>
    </div>
  );
}
