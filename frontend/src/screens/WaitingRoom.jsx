import { useState } from 'react';

import { MAX_NAME_LENGTH, MIN_PLAYERS } from '../engine/index.js';

import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import { Alert, AlertSlot } from '../components/ui/Alert.jsx';
import TargetPicker from '../components/TargetPicker.jsx';
import PlayerRoster from '../components/PlayerRoster.jsx';
import RoomCode from '../components/RoomCode.jsx';
import ConnectionBadge from '../components/ConnectionBadge.jsx';
import { pluralize } from '../lib/format.js';

/**
 * Online waiting room. Visible to everyone; host-only controls are gated on
 * `isHost` *and* re-checked by the server, so a crafted client gains nothing.
 */
export default function WaitingRoom({ online, onGameStarted, onLeave }) {
  const { room, game, players, session, isHost, connection, busy, error, notice } = online;
  const [seatName, setSeatName] = useState('');
  const [localError, setLocalError] = useState(null);

  if (!room || !game) return null;

  const connectedCount = room.connectedCount ?? players.filter((p) => p.connected).length;
  const canStart =
    isHost &&
    players.length >= MIN_PLAYERS &&
    Boolean(game.targetNumber) &&
    game.targetNumber > 0;

  const startBlockedReason = !isHost
    ? 'Only the host can start the game.'
    : players.length < MIN_PLAYERS
      ? `Waiting for at least ${MIN_PLAYERS} players (${players.length} in the room).`
      : !game.targetNumber
        ? 'Choose a target number to start.'
        : null;

  const addSeat = async () => {
    setLocalError(null);
    if (seatName.trim() === '') {
      setLocalError('Enter a name for the player you are adding.');
      return;
    }
    const result = await online.addSeat(seatName.trim());
    if (result) setSeatName('');
  };

  return (
    <div className="mx-auto grid max-w-4xl gap-4 lg:grid-cols-[1.05fr_0.95fr]">
      {/* ------------------------------- left ------------------------------ */}
      <div className="space-y-4">
        <Card>
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-2xl font-bold text-white">Waiting room</h1>
              <p className="mt-0.5 text-sm text-slate-400">
                The game starts once the host is ready.
              </p>
            </div>
            <ConnectionBadge status={connection} />
          </div>

          <RoomCode code={room.roomCode} className="mt-4" />
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <span className="label">Participants</span>
            <span className="chip tnum">
              <span className="h-1.5 w-1.5 rounded-full bg-mint" />
              {pluralize(connectedCount, 'connected')}
              {players.length !== connectedCount && ` of ${players.length}`}
            </span>
          </div>

          <div className="mt-3">
            <PlayerRoster
              players={players}
              viewerId={session?.playerId}
              onRemove={isHost ? (id) => online.removeParticipant(id) : null}
              canRemove={isHost}
              showStats={false}
            />
          </div>

          {isHost && (
            <div className="mt-4 border-t border-white/[0.07] pt-3">
              {/* Note: seats reserved here stay 'not connected' until someone
                  joins with that name — the host cannot play on their behalf. */}
              <label className="label" htmlFor="seat-name">
                Add a player by name
              </label>
              <div className="mt-1.5 flex gap-2">
                <input
                  id="seat-name"
                  type="text"
                  value={seatName}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(event) => {
                    setSeatName(event.target.value);
                    setLocalError(null);
                  }}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') addSeat();
                  }}
                  placeholder="Reserve a seat for someone"
                  className="field !py-2.5"
                />
                <Button
                  onClick={addSeat}
                  variant="secondary"
                  size="sm"
                  loading={busy === 'room:addSeat'}
                  className="shrink-0"
                >
                  Add
                </Button>
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500">
                Reserved seats are claimed automatically when someone joins with that name.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* ------------------------------- right ----------------------------- */}
      <div className="space-y-4">
        <Card>
          <TargetPicker
            value={game.targetNumber}
            onChange={(value) => value && online.chooseTarget(value)}
            disabled={!isHost}
            compact
            label={isHost ? 'Target number' : 'Target (set by host)'}
            hint={isHost ? undefined : 'Read-only'}
          />

          {!isHost && (
            <p className="mt-3 text-xs text-slate-400">
              The host picks the target. Once the game starts, players and target are locked.
            </p>
          )}
        </Card>

        <AlertSlot>
          {(localError || error) && (
            <Alert tone="error" onDismiss={() => { setLocalError(null); online.clearError(); }}>
              {localError || error.message}
            </Alert>
          )}
        </AlertSlot>

        <AlertSlot>
          {notice && (
            <Alert tone="warning" onDismiss={online.clearNotice}>
              {notice}
            </Alert>
          )}
        </AlertSlot>

        {isHost ? (
          <div>
            <Button
              onClick={async () => {
                const result = await online.begin();
                if (result) onGameStarted();
              }}
              size="lg"
              className="w-full"
              disabled={!canStart}
              loading={busy === 'game:start'}
            >
              Start Game
            </Button>
            {startBlockedReason && (
              <p className="mt-2 text-center text-xs text-slate-400">{startBlockedReason}</p>
            )}
          </div>
        ) : (
          <div className="surface-flat flex items-center gap-3 p-4">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute h-full w-full animate-ping rounded-full bg-accent opacity-70" />
              <span className="relative h-2.5 w-2.5 rounded-full bg-accent" />
            </span>
            <p className="text-sm text-slate-300">
              Waiting for the host to start the game…
            </p>
          </div>
        )}

        <Button onClick={onLeave} variant="ghost" className="w-full">
          Leave room
        </Button>
      </div>
    </div>
  );
}
