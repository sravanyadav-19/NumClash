import { useCallback, useEffect, useRef, useState } from 'react';

import { computeLocalProbability } from '../probability/localProbability.js';

/**
 * Win Probability state for both modes.
 *
 * Online: the figure arrives on a private `probability:update` event addressed
 * to this socket only. This hook never requests another player's data and never
 * computes a figure from room state — if the server has not sent one, there is
 * nothing to show.
 *
 * Local: computed in-browser from the same core module the server uses.
 *
 * Display contract (identical in both modes):
 *   · `payload` holds the last value that passed validation, and is never
 *     cleared by a failure or an in-flight calculation;
 *   · `status` says what is happening now: idle | loading | ready | updating |
 *     failed | completed;
 *   · a stale figure is never presented as current — an update is only adopted
 *     if its `stateVersion` is newer than (or equal to) the one on screen.
 */

const INITIAL = {
  status: 'idle',
  payload: null,
  error: null,
};

export function useWinProbability({
  mode,
  socket,
  game,
  playerId,
  stateVersion,
  connected,
  simulations = 10_000,
}) {
  const [state, setState] = useState(INITIAL);
  const versionRef = useRef(-1);
  const previousCombinedRef = useRef(null);
  const pendingLocalRef = useRef(null);
  const mountedRef = useRef(true);

  const isLocal = mode === 'local';

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  /** Adopt a payload only if it is not older than what is on screen. */
  const adopt = useCallback((payload) => {
    if (!payload || typeof payload !== 'object') return;
    if (!payload.probability || typeof payload.probability.combined !== 'number') return;
    if (!Number.isFinite(payload.probability.combined)) return;

    const version = Number.isInteger(payload.stateVersion) ? payload.stateVersion : 0;
    // Reject anything computed from an older position than we are displaying.
    if (version < versionRef.current) return;

    versionRef.current = version;
    setState({
      status: payload.completed ? 'completed' : 'ready',
      payload,
      error: null,
    });
  }, []);

  /* ---------------------------------------------------------------- */
  /* online: private socket events                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (isLocal || !socket) return undefined;

    const onUpdate = (payload) => adopt(payload);

    const onUnavailable = (payload) => {
      // Keep the last valid figure on screen; surface the reason quietly.
      setState((current) => ({
        ...current,
        status: current.payload ? (current.payload.completed ? 'completed' : 'failed') : 'failed',
        error: payload?.message ?? 'Win probability is unavailable for this move.',
      }));
    };

    socket.on('probability:update', onUpdate);
    socket.on('probability:unavailable', onUnavailable);

    return () => {
      socket.off('probability:update', onUpdate);
      socket.off('probability:unavailable', onUnavailable);
    };
  }, [adopt, isLocal, socket]);

  /* ---------------------------------------------------------------- */
  /* ask for the current figure when we (re)join or reconnect          */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (isLocal || !socket || !connected || !playerId || !game) return;
    // `probability:request` returns only the caller's own data; a game that has
    // not started yet has nothing to ask for.
    if (game.status !== 'active' && game.status !== 'completed') return;
    socket.emit('probability:request', {}, () => {});
  }, [connected, game, isLocal, playerId, socket]);

  /* ---------------------------------------------------------------- */
  /* local: compute in-browser                                         */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    if (!isLocal || !game || !playerId) {
      if (!isLocal) return;
      setState(INITIAL);
      return;
    }

    // Nothing to estimate before the first move.
    if (game.status !== 'active' && game.status !== 'completed') {
      setState(INITIAL);
      versionRef.current = -1;
      previousCombinedRef.current = null;
      return;
    }

    // Reject duplicate work for a position already computed.
    if (game.turnRevision === versionRef.current && state.payload) return;

    setState((current) => ({
      ...current,
      status: current.payload ? 'updating' : 'loading',
    }));

    // Deferred so the move animation paints before the simulation blocks.
    const handle = setTimeout(() => {
      const previous = previousCombinedRef.current;
      const result = computeLocalProbability(game, playerId, { simulations, previous });

      if (!mountedRef.current) return;

      if (!result.ok) {
        setState((current) => ({
          ...current,
          status: current.payload ? 'failed' : 'failed',
          error: 'Win probability could not be calculated for this move.',
        }));
        return;
      }

      previousCombinedRef.current = result.payload.probability.combined;
      adopt(result.payload);
    }, 0);

    pendingLocalRef.current = handle;
    return () => clearTimeout(handle);
    // `state.payload` is intentionally not a dependency: it would re-run the
    // effect on every figure change and compute in a loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adopt, game, isLocal, playerId, simulations]);

  /* ---------------------------------------------------------------- */
  /* lifecycle                                                         */
  /* ---------------------------------------------------------------- */

  // A round restart invalidates everything on screen.
  useEffect(() => {
    if (!game) return;
    if (game.round === undefined) return;
    versionRef.current = -1;
    previousCombinedRef.current = null;
    setState(INITIAL);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.round]);

  // Mark "updating" as soon as a new version appears, keeping the old figure.
  useEffect(() => {
    if (isLocal) return;
    if (!Number.isInteger(stateVersion)) return;
    if (stateVersion > versionRef.current) {
      setState((current) =>
        current.payload ? { ...current, status: 'updating' } : { ...current, status: 'loading' },
      );
    }
  }, [isLocal, stateVersion]);

  return {
    ...state,
    isLocal,
    /** Convenience: the figure to render, or null. */
    combined: state.payload?.probability.combined ?? null,
  };
}
