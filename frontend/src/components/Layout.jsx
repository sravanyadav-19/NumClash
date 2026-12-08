import { motion } from 'framer-motion';

import Brand from './Brand.jsx';

/** Ambient floating number tiles behind the content. */
function Backdrop() {
  const tiles = [
    { n: '7', top: '12%', left: '6%', delay: 0, size: 'text-6xl' },
    { n: '3', top: '68%', left: '10%', delay: 1.2, size: 'text-5xl' },
    { n: '10', top: '22%', left: '86%', delay: 0.6, size: 'text-5xl' },
    { n: '1', top: '76%', left: '88%', delay: 1.8, size: 'text-7xl' },
    { n: '5', top: '46%', left: '94%', delay: 2.4, size: 'text-4xl' },
  ];
  return (
    <div className="pointer-events-none fixed inset-0 -z-[1] hidden select-none overflow-hidden lg:block" aria-hidden="true">
      {tiles.map((tile, i) => (
        <span
          key={i}
          className={`absolute animate-floaty font-display font-bold text-white/[0.035] ${tile.size}`}
          style={{ top: tile.top, left: tile.left, animationDelay: `${tile.delay}s` }}
        >
          {tile.n}
        </span>
      ))}
    </div>
  );
}

/** Page shell: ambient background, sticky header, animated content transitions. */
export default function Layout({ children, onHome, headerRight, maxWidth = 'max-w-5xl', keyName }) {
  return (
    <>
      <div className="app-bg" aria-hidden="true" />
      <Backdrop />

      <div className="flex min-h-full flex-col">
        <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink-900/70 backdrop-blur-xl">
          <div className={`mx-auto flex w-full items-center justify-between gap-3 px-4 py-3 sm:px-6 ${maxWidth}`}>
            <Brand onClick={onHome} />
            <div className="flex items-center gap-2">{headerRight}</div>
          </div>
        </header>

        <motion.main
          key={keyName}
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className={`mx-auto w-full flex-1 px-4 py-6 pb-24 sm:px-6 sm:py-8 ${maxWidth}`}
        >
          {children}
        </motion.main>

        <footer className="border-t border-white/[0.05] px-4 py-4 text-center text-[11px] text-slate-600">
          NumClash — land on the target exactly. No accounts, no tracking.
        </footer>
      </div>
    </>
  );
}
