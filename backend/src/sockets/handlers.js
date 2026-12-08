import { ERROR, STATUS, GameError, isGameError, toPublicState } from '../engine/index.js';

import { DISCONNECTION_POLICY } from '../config.js';
import { isValidPayload } from '../probability/probabilityValidator.js';

/**
 * Socket.IO event wiring.
 *
 * Trust model: the client may only send
 *   - a display name, a room code, and a target number (all re-validated)
 *   - its own playerId + sessionToken (proof of seat ownership)
 *   - a number to play, plus the turn revision it saw
 * It may never send a score, a turn index, or a winner. Those exist only in
 * server-derived state.
 *
 * Every acknowledgment has the shape { ok: true, ... } | { ok: false, code, message }.
 */
export function registerSocketHandlers(io, rooms, options = {}) {
  const broadcastRoom = (room) => {
    io.to(room.code).emit('room:state', rooms.snapshot(room));
  };

  /* ------------------------------------------------------------------ */
  /* Win Probability — private delivery                                  */
  /*                                                                     */
  /* Privacy rules enforced here, not in the UI:                         */
  /*  · a payload is addressed to a socket id looked up server-side from */
  /*    the room's own session table — a client id is never trusted;     */
  /*  · the request handler derives the requester from socket.data,      */
  /*    which is written only when a seat is bound to that socket;       */
  /*  · every payload is validated before it is emitted.                 */
  /* ------------------------------------------------------------------ */
  const probability = options.probability ?? null;

  /** All sockets currently holding this player's seat in this room. */
  const socketsFor = (room, playerId) => {
    const ids = rooms.socketIdsFor(room, playerId);
    const live = [];
    for (const id of ids) {
      const socket = io.sockets.sockets.get(id);
      if (socket) live.push(socket);
    }
    return live;
  };

  const emitPrivate = (room, playerId, event, payload) => {
    let sent = 0;
    for (const socket of socketsFor(room, playerId)) {
      socket.emit(event, payload);
      sent += 1;
    }
    return sent;
  };

  /**
   * Recalculate for every player and deliver each their own figure.
   *
   * Fire-and-forget by design: the public `room:state` broadcast must not wait
   * for simulations. The engine is responsible for staleness and for telling
   * players when a calculation fails.
   */
  const recalculate = (room) => {
    if (!probability) return null;
    const game = room.game;
    if (game.status !== STATUS.ACTIVE && game.status !== STATUS.COMPLETED) return null;

    return Promise.resolve(
      probability.onAcceptedMove({
      roomCode: room.code,
      game,
      stateVersion: game.turnRevision,
        deliver: (playerId, payload) => {
          // Validate before emitting: a malformed payload never reaches a client.
          if (!isValidPayload(payload)) {
            emitPrivate(room, playerId, 'probability:unavailable', {
              gameId: game.gameId,
              stateVersion: game.turnRevision,
              reason: 'invalid_result',
              message: 'Win probability could not be calculated for this move.',
            });
            return;
          }
          emitPrivate(room, playerId, 'probability:update', payload);
        },
        deliverUnavailable: (playerId, reason) => {
          emitPrivate(room, playerId, 'probability:unavailable', {
            gameId: game.gameId,
            stateVersion: game.turnRevision,
            reason: 'calculation_failed',
            message: 'Win probability could not be calculated for this move.',
            detail: reason,
          });
        },
      }),
    ).catch((error) => {
      // eslint-disable-next-line no-console
      console.error('[probability] calculation failed:', error?.message);
    });
  };

  /**
   * Resolve the authenticated seat for a socket.
   * socket.data is server-written in bindSocket; nothing here reads a
   * client-supplied player id.
   */
  const seatOf = (socket) => {
    const data = socket.data ?? {};
    if (!data.roomCode || !data.playerId) return null;
    const room = rooms.store.get(data.roomCode);
    if (!room) return null;
    const seat = room.sessions.get(data.playerId);
    if (!seat) return null;
    return { room, seat, playerId: data.playerId };
  };

  const ack = (callback, payload) => {
    if (typeof callback === 'function') callback(payload);
  };

  const fail = (callback, error) => {
    const code = isGameError(error) ? error.code : ERROR.INVALID_STATE;
    const message = error?.message ?? 'Something went wrong. Please try again.';
    ack(callback, { ok: false, code, message });
  };

  /** Wrap a handler so no thrown error can crash the process or go unreported. */
  const guard = (socket, handler) =>
    (...args) => {
      const callback = args[args.length - 1];
      try {
        const result = handler(...args);
        if (result !== undefined) ack(callback, { ok: true, ...result });
      } catch (error) {
        if (!isGameError(error)) {
          // eslint-disable-next-line no-console
          console.error('[socket error]', error);
        }
        fail(callback, error);
      }
    };

  io.on('connection', (socket) => {
    // ---- room creation -------------------------------------------------
    socket.on(
      'room:create',
      guard(socket, ({ name } = {}) => {
        const { room, playerId, sessionToken } = rooms.createRoom(
          { name, socketId: socket.id },
          socket,
        );
        socket.join(room.code);
        rooms.joinChannel(room, socket);
        // Server-side identity for the private channel. Never client-supplied.
        socket.data.roomCode = room.code;
        socket.data.playerId = playerId;
        broadcastRoom(room);
        return {
          roomCode: room.code,
          playerId,
          sessionToken,
          state: rooms.snapshot(room),
        };
      }),
    );

    // ---- join ----------------------------------------------------------
    socket.on(
      'room:join',
      guard(socket, ({ roomCode, name } = {}) => {
        const { room, playerId, sessionToken } = rooms.joinRoom({
          roomCode,
          name,
          socketId: socket.id,
        });
        socket.join(room.code);
        rooms.joinChannel(room, socket);
        // Server-side identity for the private channel. Never client-supplied.
        socket.data.roomCode = room.code;
        socket.data.playerId = playerId;
        broadcastRoom(room);
        // Reauthorise this socket for its own probability, and nothing else.
        if (probability) {
          const stored = probability.lastResultFor(room.code, playerId);
          if (stored) socket.emit('probability:update', stored);
        }
        return { roomCode: room.code, playerId, sessionToken, state: rooms.snapshot(room) };
      }),
    );

    // ---- reconnect -----------------------------------------------------
    socket.on(
      'room:reconnect',
      guard(socket, ({ roomCode, playerId, sessionToken } = {}) => {
        const { room } = rooms.reconnect({
          roomCode,
          playerId,
          sessionToken,
          socketId: socket.id,
        });
        socket.join(room.code);
        rooms.joinChannel(room, socket);
        // Server-side identity for the private channel. Never client-supplied.
        socket.data.roomCode = room.code;
        socket.data.playerId = playerId;
        broadcastRoom(room);
        // Reauthorise this socket for its own probability, and nothing else.
        if (probability) {
          const stored = probability.lastResultFor(room.code, playerId);
          if (stored) socket.emit('probability:update', stored);
        }
        return { roomCode: room.code, playerId, sessionToken, state: rooms.snapshot(room) };
      }),
    );

    // ---- lobby: target -------------------------------------------------
    socket.on(
      'room:setTarget',
      guard(socket, ({ roomCode, playerId, sessionToken, target } = {}) => {
        const room = rooms.setTarget({ roomCode, playerId, sessionToken, target });
        broadcastRoom(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    // ---- lobby: seats --------------------------------------------------
    socket.on(
      'room:addSeat',
      guard(socket, ({ roomCode, playerId, sessionToken, name } = {}) => {
        const room = rooms.addSeat({ roomCode, playerId, sessionToken, name });
        broadcastRoom(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    socket.on(
      'room:removePlayer',
      guard(socket, ({ roomCode, playerId, sessionToken, targetPlayerId } = {}) => {
        const { room, removedSocketId } = rooms.removePlayer({
          roomCode,
          playerId,
          sessionToken,
          targetPlayerId,
        });
        if (removedSocketId) {
          const removed = io.sockets.sockets.get(removedSocketId);
          if (removed) {
            removed.emit('room:kicked', {
              message: 'The host removed you from the room.',
            });
            removed.leave(room.code);
            rooms.leaveChannel(room.code, removed);
          }
        }
        broadcastRoom(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    // ---- game lifecycle ------------------------------------------------
    socket.on(
      'game:start',
      guard(socket, ({ roomCode, playerId, sessionToken } = {}) => {
        const room = rooms.startGame({ roomCode, playerId, sessionToken });
        broadcastRoom(room);
        recalculate(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    socket.on(
      'game:restart',
      guard(socket, ({ roomCode, playerId, sessionToken } = {}) => {
        const room = rooms.restartGame({ roomCode, playerId, sessionToken });
        if (probability) probability.resetRoom(room.code);
        broadcastRoom(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    // ---- the move ------------------------------------------------------
    socket.on(
      'game:move',
      guard(socket, ({ roomCode, playerId, sessionToken, number, expectedRevision } = {}) => {
        const room = rooms.submitMove({
          roomCode,
          playerId,
          sessionToken,
          number,
          expectedRevision,
        });
        // Public sync first (unchanged), then private probability per player.
        broadcastRoom(room);
        recalculate(room);
        return { state: rooms.snapshot(room) };
      }),
    );

    // ---- private probability -------------------------------------------
    //
    // Derives the recipient from server-side socket state. A payload naming
    // another player, another room, or no seat at all is rejected. The response
    // contains only the requester's own figure.
    socket.on(
      'probability:request',
      guard(socket, () => {
        if (!probability) {
          throw new GameError(ERROR.INVALID_STATE, 'Win probability is not available.');
        }
        const seat = seatOf(socket);
        if (!seat) {
          throw new GameError(ERROR.NOT_A_PLAYER, 'You are not seated in a room.');
        }
        const { room, playerId } = seat;

        const stored = probability.lastResultFor(room.code, playerId);
        if (!stored) {
          // Nothing valid yet: say so, do not invent a figure.
          socket.emit('probability:unavailable', {
            gameId: room.game.gameId,
            stateVersion: room.game.turnRevision,
            reason: 'not_calculated',
            message: 'Win probability is still being calculated.',
          });
          return { pending: true };
        }
        socket.emit('probability:update', stored);
        return { stateVersion: stored.stateVersion };
      }),
    );

    // ---- leaving -------------------------------------------------------
    socket.on(
      'room:leave',
      guard(socket, ({ roomCode, playerId } = {}) => {
        const room = rooms.leaveRoom({ roomCode, playerId });
        rooms.leaveChannel(room.code, socket);
        socket.leave(room.code);
        if (room.game.players.length === 0) {
          rooms.store.delete(room.code);
          if (probability) probability.forgetRoom(room.code);
        } else {
          broadcastRoom(room);
        }
        return { left: true };
      }),
    );

    // ---- disconnect ----------------------------------------------------
    socket.on('disconnect', () => {
      const result = rooms.markDisconnected(socket.id);
      if (!result) return;
      const { room, playerId } = result;

      const player = room.game.players.find((p) => p.playerId === playerId);
      io.to(room.code).emit('room:playerDisconnected', {
        playerId,
        name: player?.name ?? 'A player',
        isHost: room.hostPlayerId === playerId,
        // Documented policy echoed to clients so the UI can explain itself.
        policy: DISCONNECTION_POLICY,
        message:
          room.hostPlayerId === playerId
            ? `${player?.name ?? 'The host'} (host) disconnected. The room is paused for host actions until they return.`
            : `${player?.name ?? 'A player'} disconnected. Their turn is held — it will not be skipped.`,
      });
      broadcastRoom(room);
    });

    socket.on('error', (error) => {
      // eslint-disable-next-line no-console
      console.error('[socket]', error?.message);
    });
  });

  // Expire idle rooms and tell anyone still listening.
  rooms.startSweeper(undefined, (room) => {
    if (probability) probability.forgetRoom(room.code);
    io.to(room.code).emit('room:expired', {
      message: 'This room was closed after a period of inactivity.',
    });
  });

  return io;
}

export { toPublicState };
