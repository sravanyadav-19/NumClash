import { useCallback, useEffect, useRef, useState } from 'react';

import { getSocket } from '../lib/socket.js';
import { clearSession, loadSession, saveSession } from '../lib/session.js';
import { ApiError, describeSocketProblem, toApiError } from '../lib/errors.js';

const ACK_TIMEOUT_MS = 12000;

/**
 * Online multiplayer state, driven entirely by real Socket.IO traffic.
 *
 * The client is deliberately dumb: it renders whatever `room:state` says and
 * sends intents. It never computes the score, the active player or the winner,
 * so a tampered client cannot change the game.
 */
export function useOnlineGame() {
  const socket = getSocket();

  const [connection, setConnection] = useState(socket.connected ? 'connected' : 'connecting');
  const [session, setSession] = useState(() => loadSession());
  const [room, setRoom] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [restoring, setRestoring] = useState(() => Boolean(loadSession()));

  const sessionRef = useRef(session);
  sessionRef.current = session;
  const joiningRef = useRef(false);

  const clearError = useCallback(() => setError(null), []);
  const clearNotice = useCallback(() => setNotice(null), []);

  /** Emit with an ack + timeout, surfacing every failure as an ApiError. */
  const emitAsync = useCallback(
    (event, payload) =>
      new Promise((resolve, reject) => {
        if (!socket.connected) {
          reject(new ApiError('OFFLINE', 'You are offline. Reconnecting…'));
          return;
        }
        const timer = setTimeout(() => {
          reject(new ApiError('TIMEOUT', 'The server did not respond. Please try again.'));
        }, ACK_TIMEOUT_MS);

        socket.emit(event, payload, (response) => {
          clearTimeout(timer);
          if (response?.ok) resolve(response);
          else reject(new ApiError(response?.code ?? 'UNKNOWN', response?.message ?? 'Request failed.'));
        });
      }),
    [socket],
  );

  /* ---------------------------------------------------------------- */
  /* socket wiring                                                     */
  /* ---------------------------------------------------------------- */

  useEffect(() => {
    const onConnect = () => {
      setConnection('connected');
      // A reconnect must restore the seat automatically, without the player
      // having to re-enter the room code.
      const current = sessionRef.current;
      if (current && !joiningRef.current) {
        socket.emit(
          'room:reconnect',
          {
            roomCode: current.roomCode,
            playerId: current.playerId,
            sessionToken: current.sessionToken,
          },
          (response) => {
            if (response?.ok) {
              setRoom(response.state);
              setError(null);
            } else if (response && !response.ok) {
              // Seat genuinely gone (room expired or player removed).
              clearSession();
              setSession(null);
              setRoom(null);
              setError(toApiError(response));
            }
            setRestoring(false);
          },
        );
      } else {
        setRestoring(false);
      }
    };

    const onDisconnect = (reason) => {
      setConnection('disconnected');
      if (reason !== 'io client disconnect') {
        setNotice(describeSocketProblem(reason));
      }
    };

    const onConnectError = (err) => {
      setConnection('disconnected');
      setNotice(describeSocketProblem(err?.message));
    };

    const onState = (state) => {
      setRoom(state);
      // Keep the cached session in sync with the authoritative host id.
      if (state?.roomCode) {
        setSession((current) => {
          if (!current || current.roomCode !== state.roomCode) return current;
          const next = { ...current, hostPlayerId: state.hostPlayerId };
          saveSession(next);
          return next;
        });
      }
    };

    const onKicked = ({ message }) => {
      clearSession();
      setSession(null);
      setRoom(null);
      setError(new ApiError('KICKED', message ?? 'You were removed from the room.'));
    };

    const onExpired = ({ message }) => {
      clearSession();
      setSession(null);
      setRoom(null);
      setError(new ApiError('EXPIRED', message ?? 'This room was closed.'));
    };

    const onPlayerDisconnected = ({ message }) => setNotice(message);

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);
    socket.on('room:state', onState);
    socket.on('room:kicked', onKicked);
    socket.on('room:expired', onExpired);
    socket.on('room:playerDisconnected', onPlayerDisconnected);

    // If the socket was already connected before this effect ran.
    if (socket.connected) onConnect();

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
      socket.off('room:state', onState);
      socket.off('room:kicked', onKicked);
      socket.off('room:expired', onExpired);
      socket.off('room:playerDisconnected', onPlayerDisconnected);
    };
  }, [socket]);

  /* ---------------------------------------------------------------- */
  /* actions                                                           */
  /* ---------------------------------------------------------------- */

  const adopt = useCallback((response) => {
    const next = {
      roomCode: response.roomCode,
      playerId: response.playerId,
      sessionToken: response.sessionToken,
      hostPlayerId: response.state.hostPlayerId,
    };
    saveSession(next);
    setSession(next);
    setRoom(response.state);
    setError(null);
    setNotice(null);
    return next;
  }, []);

  const withBusy = useCallback(async (label, fn) => {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (err) {
      setError(toApiError(err));
      return null;
    } finally {
      setBusy(null);
    }
  }, []);

  const createRoom = useCallback(
    (name) =>
      withBusy('create', async () => adopt(await emitAsync('room:create', { name }))),
    [adopt, emitAsync, withBusy],
  );

  const joinRoom = useCallback(
    (roomCode, name) =>
      withBusy('join', async () => {
        joiningRef.current = true;
        try {
          const response = await emitAsync('room:join', { roomCode, name });
          return adopt(response);
        } finally {
          joiningRef.current = false;
        }
      }),
    [adopt, emitAsync, withBusy],
  );

  /** Credentials for host/lobby/move calls. */
  const credentials = useCallback(() => {
    const current = sessionRef.current;
    if (!current) throw new ApiError('NO_SESSION', 'You are not in a room.');
    return {
      roomCode: current.roomCode,
      playerId: current.playerId,
      sessionToken: current.sessionToken,
    };
  }, []);

  const call = useCallback(
    (event, extra = {}, label = event) =>
      withBusy(label, () => emitAsync(event, { ...credentials(), ...extra })),
    [credentials, emitAsync, withBusy],
  );

  const chooseTarget = useCallback((target) => call('room:setTarget', { target }), [call]);
  const addSeat = useCallback((name) => call('room:addSeat', { name }), [call]);
  const removeParticipant = useCallback(
    (targetPlayerId) => call('room:removePlayer', { targetPlayerId }),
    [call],
  );
  const begin = useCallback(() => call('game:start'), [call]);
  const replay = useCallback(() => call('game:restart'), [call]);

  const play = useCallback(
    (number) =>
      call('game:move', { number, expectedRevision: room?.game?.turnRevision }, 'move'),
    [call, room?.game?.turnRevision],
  );

  const leave = useCallback(async () => {
    const current = sessionRef.current;
    if (current && socket.connected) {
      try {
        await emitAsync('room:leave', {
          roomCode: current.roomCode,
          playerId: current.playerId,
        });
      } catch {
        /* leaving must never block the UI */
      }
    }
    clearSession();
    setSession(null);
    setRoom(null);
    setError(null);
    setNotice(null);
  }, [emitAsync, socket]);

  /** Forget the local session without telling the server (used on "new game"). */
  const forget = useCallback(() => {
    clearSession();
    setSession(null);
    setRoom(null);
    setError(null);
    setNotice(null);
  }, []);

  const me = room?.game?.players?.find((p) => p.playerId === session?.playerId) ?? null;
  const isHost = Boolean(session && room && room.hostPlayerId === session.playerId);

  return {
    socket,
    connection,
    session,
    room,
    game: room?.game ?? null,
    players: room?.game?.players ?? [],
    me,
    isHost,
    error,
    notice,
    busy,
    restoring,
    clearError,
    clearNotice,
    createRoom,
    joinRoom,
    chooseTarget,
    addSeat,
    removeParticipant,
    begin,
    replay,
    play,
    leave,
    forget,
    setError,
  };
}
