import { motion } from 'framer-motion';

import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import WinProbabilityPanel from '../components/probability/WinProbabilityPanel.jsx';
import Celebration from '../components/Celebration.jsx';
import MoveHistory, { MoveHistoryHeader } from '../components/MoveHistory.jsx';
import { formatNumber, initialsOf, playerColor } from '../lib/format.js';

/**
 * Victory screen: winner, final numbers, full history, replay and exit.
 * Shown to every client in online mode (including the non-winners).
 */
export default function Winner({
  probability = null,
  game,
  isLocal,
  viewerId = null,
  onPlayAgain,
  onReturnToMenu,
  isHost = true,
  busy,
  replayLabel,
  replayHint,
}) {
  if (!game?.winner) return null;

  const { winner } = game;
  const winnerIndex = Math.max(
    0,
    game.players.findIndex((p) => p.playerId === winner.playerId),
  );
  const color = playerColor(winnerIndex);
  const isMine = viewerId === winner.playerId;

  return (
    <div className="relative mx-auto max-w-3xl">
      <Celebration />

      <motion.div
        initial={{ opacity: 0, scale: 0.94, y: 20 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 260, damping: 24 }}
        className="relative"
      >
        <Card className="overflow-hidden !p-0">
          {/* Header */}
          <div className="relative border-b border-white/10 bg-gradient-to-br from-accent/[0.16] via-transparent to-transparent px-5 py-8 text-center sm:px-8">
            <motion.div
              initial={{ scale: 0.6, rotate: -12, opacity: 0 }}
              animate={{ scale: 1, rotate: 0, opacity: 1 }}
              transition={{ delay: 0.12, type: 'spring', stiffness: 240, damping: 16 }}
              className={`mx-auto flex h-20 w-20 items-center justify-center rounded-2xl font-display text-2xl font-bold ring-2 ${color.bg} ${color.text} ${color.ring}`}
            >
              {initialsOf(winner.name)}
            </motion.div>

            <motion.p
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.22 }}
              className="mt-4 text-xs font-bold uppercase tracking-[0.2em] text-accent"
            >
              {isMine ? 'You win' : 'Winner'}
            </motion.p>

            <motion.h1
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.28 }}
              className="mt-1 font-display text-4xl font-bold tracking-tight text-white sm:text-5xl"
            >
              {winner.name}
            </motion.h1>

            <motion.p
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.38 }}
              className="mt-2 text-sm text-slate-300"
            >
              hit the target exactly in{' '}
              <span className="font-semibold text-white tnum">{winner.totalMoves}</span>{' '}
              {winner.totalMoves === 1 ? 'move' : 'moves'}
            </motion.p>
          </div>

          {/* Final numbers */}
          <div className="grid grid-cols-3 divide-x divide-white/[0.07] border-b border-white/[0.07]">
            <div className="px-2 py-4 text-center">
              <p className="label">Target</p>
              <p className="mt-1 font-display text-2xl font-bold text-accent tnum">
                {formatNumber(game.targetNumber)}
              </p>
            </div>
            <div className="px-2 py-4 text-center">
              <p className="label">Final score</p>
              <p className="mt-1 font-display text-2xl font-bold text-mint tnum">
                {formatNumber(game.currentScore)}
              </p>
            </div>
            <div className="px-2 py-4 text-center">
              <p className="label">Moves</p>
              <p className="mt-1 font-display text-2xl font-bold text-white tnum">
                {game.moveHistory.length}
              </p>
            </div>
          </div>

          {/* History */}
          <div className="px-4 py-4 sm:px-6">
            <p className="label mb-2">Full move history</p>
            <MoveHistoryHeader />
            <MoveHistory moves={game.moveHistory} players={game.players} maxHeight="14rem" />
          </div>

          {/* Actions */}
          <div className="space-y-2 border-t border-white/[0.07] p-4 sm:p-5">
            {isHost ? (
              <Button
                onClick={onPlayAgain}
                size="lg"
                className="w-full"
                loading={busy === 'game:restart'}
              >
                <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
                </svg>
                {replayLabel ?? (isLocal ? 'Play Again' : 'Back to waiting room')}
              </Button>
            ) : (
              <div className="surface-flat px-4 py-3 text-center text-sm text-slate-300">
                {replayHint ?? 'Waiting for the host to start another round…'}
              </div>
            )}

            <Button onClick={onReturnToMenu} variant="secondary" className="w-full">
              Return to Menu
            </Button>
          </div>
        </Card>
      </motion.div>

      {probability && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.3 }}
          className="relative mt-4"
        >
          <WinProbabilityPanel
            status={probability.status}
            payload={probability.payload}
            error={probability.error}
          />
        </motion.div>
      )}
    </div>
  );
}
