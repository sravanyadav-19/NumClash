import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';

import { MAX_NAME_LENGTH, MIN_PLAYERS, parsePlayerName } from '../engine/index.js';

import Button from '../components/ui/Button.jsx';
import Card from '../components/ui/Card.jsx';
import SegmentedControl from '../components/ui/Toggle.jsx';
import { Alert, AlertSlot } from '../components/ui/Alert.jsx';
import TargetPicker from '../components/TargetPicker.jsx';
import PlayerRoster from '../components/PlayerRoster.jsx';
import { loadName, saveName } from '../lib/session.js';

const DEFAULT_NAMES = ['Player 1', 'Player 2'];

/**
 * Game setup.
 *
 * Handles both modes:
 *  - Local: build the roster on this device, pick a target, start immediately.
 *  - Online: create a room (host) or join one by code; the target is chosen in
 *    the waiting room instead, because the roster is not known yet.
 */
export default function Setup({
  mode,
  onModeChange,
  onBack,
  local,
  online,
  onLocalStarted,
  onRoomReady,
}) {
  const isLocal = mode === 'local';

  /* ---------------------------- shared state --------------------------- */
  const [names, setNames] = useState(() => [...DEFAULT_NAMES]);
  const [target, setTarget] = useState(100);
  const [formError, setFormError] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  /* ---------------------------- online state --------------------------- */
  const [onlineAction, setOnlineAction] = useState('create'); // 'create' | 'join'
  const [myName, setMyName] = useState(() => loadName());
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const codeRef = useRef(null);

  const localError = local.error?.message ?? null;
  const onlineError = online.error?.message ?? null;

  /* --------------------------- local handlers -------------------------- */

  const nameError = useMemo(() => {
    // Live-validate only once the user has typed something.
    if (!isLocal) return null;
    for (let i = 0; i < names.length; i += 1) {
      if (names[i].trim() === '') continue;
      try {
        parsePlayerName(names[i], {
          existingNames: names.filter((_, index) => index !== i),
        });
      } catch (error) {
        return `Player ${i + 1}: ${error.message}`;
      }
    }
    return null;
  }, [names, isLocal]);

  /**
   * One explicit reason the local game cannot start yet, shown under the button
   * so a disabled Start is never a mystery.
   */
  const startBlockedReason = useMemo(() => {
    if (!isLocal) return null;
    if (names.some((name) => name.trim() === '')) return 'Every player needs a name.';
    if (nameError) return nameError;
    if (!target || target < 1) return 'Choose a target number above to start.';
    if (names.length < MIN_PLAYERS) return `Add at least ${MIN_PLAYERS} players to start.`;
    return null;
  }, [isLocal, names, nameError, target]);

  const updateName = (index, value) => {
    setNames((current) => current.map((name, i) => (i === index ? value : name)));
    setFormError(null);
  };

  const addPlayer = () => {
    if (names.length >= 12) {
      setFormError('The board gets unreadable past 12 players on one device.');
      return;
    }
    setNames((current) => [...current, `Player ${current.length + 1}`]);
    setFormError(null);
  };

  const removePlayerAt = (index) => {
    if (names.length <= MIN_PLAYERS) {
      setFormError(`A game needs at least ${MIN_PLAYERS} players.`);
      return;
    }
    setNames((current) => current.filter((_, i) => i !== index));
    setFormError(null);
  };

  const startLocal = () => {
    setFormError(null);
    if (names.length < MIN_PLAYERS) {
      setFormError(`Add at least ${MIN_PLAYERS} players to start.`);
      return;
    }
    if (names.some((name) => name.trim() === '')) {
      setFormError('Every player needs a name.');
      return;
    }
    if (!target) {
      setFormError('Choose a target number, or enter a custom one.');
      return;
    }
    if (nameError) {
      setFormError(nameError);
      return;
    }

    // Reset any previous local game, then register players and the target.
    local.reset();
    let ok = true;
    for (const name of names) {
      ok = local.addLocalPlayer(name.trim());
      if (!ok) break;
    }
    if (ok) ok = local.chooseTarget(target);
    if (ok) ok = local.begin();
    if (ok) onLocalStarted();
  };

  /* -------------------------- online handlers -------------------------- */

  useEffect(() => {
    if (isLocal) return;
    if (onlineAction === 'join') {
      // Focus the code field when the user switches to Join.
      const timer = setTimeout(() => codeRef.current?.focus(), 120);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [onlineAction, isLocal]);

  const validateMyName = () => {
    try {
      return parsePlayerName(myName);
    } catch (error) {
      setFormError(error.message);
      return null;
    }
  };

  const createRoom = async () => {
    setFormError(null);
    const name = validateMyName();
    if (!name) return;
    setSubmitting(true);
    saveName(name);
    const session = await online.createRoom(name);
    setSubmitting(false);
    if (session) onRoomReady();
  };

  const joinRoom = async () => {
    setFormError(null);
    const name = validateMyName();
    if (!name) return;
    const code = roomCodeInput.trim().toUpperCase();
    if (code.length !== 6) {
      setFormError('Room codes are 6 characters, e.g. K7QW2M.');
      return;
    }
    setSubmitting(true);
    saveName(name);
    const session = await online.joinRoom(code, name);
    setSubmitting(false);
    if (session) onRoomReady();
  };

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-5 flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
          aria-label="Back to menu"
        >
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m15 18-6-6 6-6" />
          </svg>
        </button>
        <div>
          <h1 className="font-display text-2xl font-bold text-white sm:text-3xl">
            {isLocal ? 'Local game' : 'Online game'}
          </h1>
          <p className="text-sm text-slate-400">
            {isLocal ? 'Everyone plays on this device.' : 'Play with friends on their own devices.'}
          </p>
        </div>
      </div>

      <SegmentedControl
        name="mode"
        className="mb-5"
        value={mode}
        onChange={onModeChange}
        options={[
          { value: 'local', label: 'Local', icon: null },
          { value: 'online', label: 'Online', icon: null },
        ]}
      />

      <AnimatePresence mode="wait">
        {isLocal ? (
          <motion.div
            key="local"
            initial={{ opacity: 0, x: -12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 12 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <Card>
              <div className="flex items-center justify-between">
                <span className="label">Players</span>
                <span className="text-xs text-slate-400 tnum">
                  {names.length} registered
                </span>
              </div>

              <ul className="mt-3 space-y-2">
                <AnimatePresence initial={false}>
                  {names.map((name, index) => (
                    <motion.li
                      key={index}
                      layout
                      initial={{ opacity: 0, y: -6 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -10 }}
                      className="flex items-center gap-2"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] font-display text-sm font-bold text-slate-300 tnum">
                        {index + 1}
                      </span>
                      <input
                        type="text"
                        value={name}
                        maxLength={MAX_NAME_LENGTH}
                        placeholder={`Player ${index + 1}`}
                        onChange={(event) => updateName(index, event.target.value)}
                        aria-label={`Name for player ${index + 1}`}
                        className="field !py-2.5"
                      />
                      <button
                        type="button"
                        onClick={() => removePlayerAt(index)}
                        disabled={names.length <= MIN_PLAYERS}
                        aria-label={`Remove player ${index + 1}`}
                        className="shrink-0 rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose/15 hover:text-rose disabled:cursor-not-allowed disabled:opacity-30"
                      >
                        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                          <path d="M18 6 6 18M6 6l12 12" />
                        </svg>
                      </button>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>

              <Button onClick={addPlayer} variant="secondary" size="sm" className="mt-3 w-full">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M12 5v14M5 12h14" />
                </svg>
                Add player
              </Button>

              <p className="mt-2 text-center text-[11px] text-slate-500">
                Minimum {MIN_PLAYERS}. Turn order is top to bottom.
              </p>
            </Card>

            <Card>
              <TargetPicker value={target} onChange={setTarget} />
            </Card>

            <AlertSlot>
              {(formError || localError) && (
                <Alert tone="error" onDismiss={() => { setFormError(null); local.clearError(); }}>
                  {formError || localError}
                </Alert>
              )}
            </AlertSlot>

            <div>
              <Button
                onClick={startLocal}
                size="lg"
                className="w-full"
                disabled={Boolean(startBlockedReason)}
              >
                Start Game
              </Button>
              {startBlockedReason && (
                <p className="mt-2 text-center text-xs text-amber-200/80">{startBlockedReason}</p>
              )}
              {!startBlockedReason && (
                <p className="mt-2 text-center text-xs text-slate-500">
                  {names.length} players · first to exactly{' '}
                  <span className="font-semibold text-accent-soft tnum">{target}</span>
                </p>
              )}
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="online"
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -12 }}
            transition={{ duration: 0.2 }}
            className="space-y-4"
          >
            <Card>
              <SegmentedControl
                name="online-action"
                value={onlineAction}
                onChange={(value) => {
                  setOnlineAction(value);
                  setFormError(null);
                  online.clearError();
                }}
                options={[
                  { value: 'create', label: 'Create Room' },
                  { value: 'join', label: 'Join Room' },
                ]}
              />

              <label className="mt-4 block">
                <span className="label">Your display name</span>
                <input
                  type="text"
                  value={myName}
                  maxLength={MAX_NAME_LENGTH}
                  onChange={(event) => {
                    setMyName(event.target.value);
                    setFormError(null);
                  }}
                  placeholder="e.g. Priya"
                  autoComplete="nickname"
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      if (onlineAction === 'create') createRoom();
                      else joinRoom();
                    }
                  }}
                  className="field mt-1.5"
                />
              </label>

              <AnimatePresence initial={false}>
                {onlineAction === 'join' && (
                  <motion.label
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: 'auto' }}
                    exit={{ opacity: 0, height: 0 }}
                    className="mt-4 block overflow-hidden"
                  >
                    <span className="label">Room code</span>
                    <input
                      ref={codeRef}
                      type="text"
                      value={roomCodeInput}
                      onChange={(event) => {
                        setRoomCodeInput(
                          event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6),
                        );
                        setFormError(null);
                      }}
                      placeholder="K7QW2M"
                      autoComplete="off"
                      autoCapitalize="characters"
                      spellCheck={false}
                      onKeyDown={(event) => {
                        if (event.key === 'Enter') joinRoom();
                      }}
                      className="field mt-1.5 text-center font-mono text-xl font-bold uppercase tracking-[0.35em]"
                    />
                  </motion.label>
                )}
              </AnimatePresence>

              <AlertSlot className="mt-4">
                {(formError || onlineError) && (
                  <Alert tone="error" onDismiss={() => { setFormError(null); online.clearError(); }}>
                    {formError || onlineError}
                  </Alert>
                )}
              </AlertSlot>

              <Button
                onClick={onlineAction === 'create' ? createRoom : joinRoom}
                size="lg"
                className="mt-4 w-full"
                loading={submitting || online.busy === 'create' || online.busy === 'join'}
              >
                {onlineAction === 'create' ? 'Create Room' : 'Join Room'}
              </Button>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="surface-flat p-4">
                <p className="text-sm font-semibold text-white">
                  {onlineAction === 'create' ? 'You become the host' : 'Joining a friend'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {onlineAction === 'create'
                    ? 'You will get a 6-character room code to share. You choose the target and start the game.'
                    : 'Ask the host for their room code. You can join until the game starts.'}
                </p>
              </div>
              <div className="surface-flat p-4">
                <p className="text-sm font-semibold text-white">Real-time &amp; cheat-proof</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  Every move is validated on the server. Dropped players can rejoin the same seat
                  without losing progress.
                </p>
              </div>
            </div>

            {online.connection !== 'connected' && (
              <Alert tone="warning">
                {online.connection === 'connecting'
                  ? 'Connecting to the game server…'
                  : 'You are offline. Reconnecting automatically — online play resumes once the connection is back.'}
              </Alert>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
