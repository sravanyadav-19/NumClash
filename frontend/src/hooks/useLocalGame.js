import { useCallback, useMemo, useState } from 'react';

import {
  MODE,
  addPlayer,
  applyMove,
  createGame,
  getActivePlayer,
  getSelectable,
  removePlayer,
  restartGame,
  setTarget,
  startGame,
  toPublicState,
} from '../engine/index.js';

import { toApiError } from '../lib/errors.js';

/**
 * Local multiplayer state.
 *
 * This is the *same* pure engine the server runs, driven directly in the
 * browser because there is no second device to synchronise with. Keeping it
 * identical means a rule can never differ between the two modes.
 */
export function useLocalGame() {
  const [game, setGame] = useState(() => createGame({ mode: MODE.LOCAL }));
  const [error, setError] = useState(null);

  const run = useCallback((fn) => {
    try {
      setGame((current) => fn(current));
      setError(null);
      return true;
    } catch (err) {
      setError(toApiError(err));
      return false;
    }
  }, []);

  const addLocalPlayer = useCallback(
    (name) => run((state) => addPlayer(state, { name })),
    [run],
  );

  const removeLocalPlayer = useCallback(
    (playerId) => run((state) => removePlayer(state, playerId)),
    [run],
  );

  const chooseTarget = useCallback(
    (target) => run((state) => setTarget(state, target)),
    [run],
  );

  const begin = useCallback(() => run((state) => startGame(state)), [run]);

  const play = useCallback(
    (number) =>
      run((state) => {
        const active = getActivePlayer(state);
        if (!active) throw new Error('There is no active player.');
        return applyMove(state, { playerId: active.playerId, number });
      }),
    [run],
  );

  const replay = useCallback(() => run((state) => restartGame(state)), [run]);

  const reset = useCallback(() => {
    setGame(createGame({ mode: MODE.LOCAL }));
    setError(null);
  }, []);

  const publicState = useMemo(() => toPublicState(game), [game]);
  const selectable = useMemo(() => getSelectable(game), [game]);

  return {
    game,
    state: publicState,
    selectable,
    activePlayer: getActivePlayer(game),
    error,
    clearError: () => setError(null),
    addLocalPlayer,
    removeLocalPlayer,
    chooseTarget,
    begin,
    play,
    replay,
    reset,
    setError,
  };
}
