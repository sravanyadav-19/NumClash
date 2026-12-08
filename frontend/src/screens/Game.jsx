import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import { Alert, AlertSlot } from '../components/ui/Alert.jsx';
import ScoreBoard from '../components/ScoreBoard.jsx';
import NumberPad from '../components/NumberPad.jsx';
import PlayerRoster from '../components/PlayerRoster.jsx';
import MoveHistory, { MoveHistoryHeader } from '../components/MoveHistory.jsx';
import TurnBanner from '../components/TurnBanner.jsx';
import ConnectionBadge from '../components/ConnectionBadge.jsx';
import WinProbabilityPanel from '../components/probability/WinProbabilityPanel.jsx';
import { playerColor } from '../lib/format.js';

/**
 * Shared gameplay screen for both modes.
 *
 * Mode differences are injected rather than branched inside the component:
 *  - local: `canAct` is always true and the banner says "pass the device"
 *  - online: `canAct` is derived from my own player id + connection
 */
export default function Game({
  game,
  isLocal,
  viewerId = null,
  canAct,
  onPlay,
  onRestart,
  onExit,
  error,
  onDismissError,
  connection,
  notice,
  onDismissNotice,
  busy,
  isHost,
  probability = null,
}) {
  const [pending, setPending] = useState(null);

  // Clear the "pending" highlight whenever the turn revision moves on.
  useEffect(() => {
    setPending(null);
  }, [game?.turnRevision]);

  if (!game) return null;

  const activePlayer = game.players.find((p) => p.playerId === game.currentPlayerId) ?? null;
  const activeIndex = game.players.findIndex((p) => p.playerId === game.currentPlayerId);
  const lastMove = game.lastMove;

  const handleSelect = async (number) => {
    setPending(number);
    const ok = await onPlay(number);
    if (!ok) setPending(null);
  };

  const lockMessage = !canAct
    ? isLocal
      ? null
      : activePlayer?.connected === false
        ? 'The active player is disconnected — their turn is being held.'
        : 'Waiting for the active player to move.'
    : null;

  return (
    <div className="mx-auto grid max-w-5xl gap-4 lg:grid-cols-[1.15fr_0.85fr] lg:items-start">
      {/* ----------------------------- main ----------------------------- */}
      <div className="space-y-4">
        <Card>
          <div className="mb-4 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="chip">
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                {isLocal ? 'Local game' : 'Online game'}
              </span>
              {!isLocal && game.players.length > 0 && (
                <span className="chip tnum">Round {game.round}</span>
              )}
            </div>
            {!isLocal && <ConnectionBadge status={connection} />}
          </div>

          <ScoreBoard game={game} />
        </Card>

        <TurnBanner
          player={activePlayer}
          index={activeIndex < 0 ? 0 : activeIndex}
          isMine={canAct}
          isOnline={!isLocal}
          disconnected={activePlayer?.connected === false}
          remaining={game.remainingScore}
        />

        <AlertSlot>
          {error && (
            <Alert tone="error" onDismiss={onDismissError}>
              {error}
            </Alert>
          )}
        </AlertSlot>

        <AlertSlot>
          {notice && (
            <Alert tone="warning" onDismiss={onDismissNotice}>
              {notice}
            </Alert>
          )}
        </AlertSlot>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <span className="label">
              {canAct ? 'Pick a number' : isLocal ? 'Number pad' : 'Locked'}
            </span>
            {lastMove && (
              <span className="text-[11px] text-slate-400 tnum">
                Last: <span className="font-semibold text-slate-200">{lastMove.playerName}</span> added{' '}
                <span className="font-semibold text-accent-soft">{lastMove.selectedNumber}</span>
              </span>
            )}
          </div>

          <NumberPad
            remaining={game.remainingScore}
            disabled={!canAct || busy === 'game:move'}
            onSelect={handleSelect}
            pendingNumber={pending}
            lockMessage={lockMessage}
          />
        </Card>
      </div>

      {/* ----------------------------- aside ---------------------------- */}
      <div className="space-y-4">
        {probability && (
          <WinProbabilityPanel
            status={probability.status}
            payload={probability.payload}
            error={probability.error}
          />
        )}

        <Card>
          <div className="flex items-center justify-between">
            <span className="label">Players · turn order</span>
            <span className="text-[11px] text-slate-500 tnum">
              {game.players.length} playing
            </span>
          </div>
          <div className="mt-3">
            <PlayerRoster
              players={game.players}
              currentPlayerId={game.currentPlayerId}
              status={game.status}
              viewerId={viewerId}
              winnerId={game.winner?.playerId}
              compact
            />
          </div>
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="label">Move history</span>
            <span className="text-[11px] text-slate-500 tnum">
              {game.moveHistory.length} {game.moveHistory.length === 1 ? 'move' : 'moves'}
            </span>
          </div>
          <div className="mt-2">
            <MoveHistoryHeader />
            <MoveHistory moves={game.moveHistory} players={game.players} maxHeight="15rem" />
          </div>
        </Card>

        {isHost && (
          <Button
            onClick={onRestart}
            variant="secondary"
            className="w-full"
            loading={busy === 'game:restart'}
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 12a9 9 0 1 0 3-6.7M3 4v5h5" />
            </svg>
            Restart game
          </Button>
        )}

        <Button onClick={onExit} variant="ghost" className="w-full">
          {isLocal ? 'Quit to menu' : 'Leave room'}
        </Button>
      </div>
    </div>
  );
}

/** A compact strip of the current turn order — used on narrow screens. */
export function TurnOrderStrip({ players, currentPlayerId }) {
  return (
    <div className="flex items-center gap-1.5 overflow-x-auto scroll-slim pb-1">
      <AnimatePresence initial={false}>
        {players.map((player, index) => {
          const isCurrent = player.playerId === currentPlayerId;
          const color = playerColor(index);
          return (
            <motion.span
              key={player.playerId}
              layout
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                isCurrent
                  ? 'border-accent/60 bg-accent/15 text-accent-soft'
                  : 'border-white/10 bg-white/[0.03] text-slate-400'
              }`}
            >
              <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${color.dot}`} />
              {player.name}
            </motion.span>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
