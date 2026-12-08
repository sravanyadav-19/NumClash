import { motion } from 'framer-motion';
import { useMemo } from 'react';

const COLORS = ['#fbbf24', '#38bdf8', '#34d399', '#a78bfa', '#fb7185', '#fb923c', '#22d3ee'];

/**
 * Lightweight confetti: ~70 absolutely-positioned divs with independent
 * transform animations. No canvas, no external asset, and it respects
 * prefers-reduced-motion via the global stylesheet.
 */
export default function Celebration({ pieces = 70 }) {
  const confetti = useMemo(
    () =>
      Array.from({ length: pieces }, (_, i) => ({
        id: i,
        left: Math.random() * 100,
        delay: Math.random() * 1.6,
        duration: 2.6 + Math.random() * 2.2,
        size: 6 + Math.random() * 8,
        color: COLORS[i % COLORS.length],
        rotate: Math.random() * 360,
        drift: (Math.random() - 0.5) * 160,
        round: Math.random() > 0.6,
      })),
    [pieces],
  );

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
      {confetti.map((piece) => (
        <motion.span
          key={piece.id}
          className={piece.round ? 'absolute block rounded-full' : 'absolute block rounded-[2px]'}
          style={{
            left: `${piece.left}%`,
            top: '-6%',
            width: piece.size,
            height: piece.round ? piece.size : piece.size * 1.8,
            backgroundColor: piece.color,
            opacity: 0.9,
          }}
          initial={{ y: '-10vh', x: 0, rotate: 0, opacity: 0 }}
          animate={{
            y: '110vh',
            x: piece.drift,
            rotate: piece.rotate + 360,
            opacity: [0, 1, 1, 0.85, 0],
          }}
          transition={{
            duration: piece.duration,
            delay: piece.delay,
            ease: 'easeIn',
            repeat: Infinity,
            repeatDelay: 0.6,
          }}
        />
      ))}
    </div>
  );
}
