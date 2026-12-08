import { ERROR, isGameError, toPublicState } from '../engine/index.js';

import { DISCONNECTION_POLICY } from '../config.js';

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
export function registerSocketHandlers(io, rooms) {
  const broadcastRoom = (room) => {
    io.to(room.code).emit('room:state', rooms.snapshot(room));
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
        broadcastRoom(room);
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
        broadcastRoom(room);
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
        return { state: rooms.snapshot(room) };
      }),
    );

    socket.on(
      'game:restart',
      guard(socket, ({ roomCode, playerId, sessionToken } = {}) => {
        const room = rooms.restartGame({ roomCode, playerId, sessionToken });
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
        broadcastRoom(room);
        return { state: rooms.snapshot(room) };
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
    io.to(room.code).emit('room:expired', {
      message: 'This room was closed after a period of inactivity.',
    });
  });

  return io;
}

export { toPublicState };
