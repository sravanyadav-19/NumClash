import { randomBytes, randomUUID } from 'node:crypto';

import {
  ERROR,
  MODE,
  STATUS,
  GameError,
  addPlayer,
  applyMove,
  createGame,
  getSelectable,
  parsePlayerName,
  removePlayer,
  restartGame,
  setPlayerConnection,
  setTarget,
  startGame,
  toPublicState,
  transferHost,
} from '../engine/index.js';

import { config } from '../config.js';
import { InMemoryRoomStore } from './store.js';

/** Ambiguous characters (0/O, 1/I/L) are excluded so codes are read aloud easily. */
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const CODE_LENGTH = 6;

function makeCode() {
  const bytes = randomBytes(CODE_LENGTH);
  let code = '';
  for (let i = 0; i < CODE_LENGTH; i += 1) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

const makeToken = () => randomBytes(24).toString('hex');

/**
 * Owns room lifecycle and is the single writer for online game state.
 *
 * Concurrency model: every mutating method runs to completion synchronously
 * within one event-loop tick and replaces `room.game` with a fresh immutable
 * state produced by the engine. Two `game:move` frames arriving "simultaneously"
 * are therefore processed strictly one after the other; the second sees the
 * already-advanced state and is rejected by the engine (out-of-turn / stale
 * revision). No partial state is ever observable.
 */
export class RoomManager {
  /**
   * @param {object} [options]
   * @param {import('./store.js').InMemoryRoomStore} [options.store]
   * @param {number} [options.inactivityMs]
   * @param {number} [options.maxRooms]
   * @param {() => number} [options.now]
   */
  constructor(options = {}) {
    this.store = options.store ?? new InMemoryRoomStore();
    this.inactivityMs = options.inactivityMs ?? config.roomInactivityMs;
    this.maxRooms = options.maxRooms ?? config.maxRooms;
    this.now = options.now ?? (() => Date.now());
    /** @type {Map<string, Set<import('socket.io').Socket>>} sockets per room code */
    this.channels = new Map();
    /** @type {Map<string, {code: string, playerId: string}>} socketId → membership */
    this.socketIndex = new Map();
    this.sweeper = null;
  }

  /* ---------------------------------------------------------------- */
  /* internal helpers                                                  */
  /* ---------------------------------------------------------------- */

  touch(room) {
    room.lastActivityAt = this.now();
    return room;
  }

  requireRoom(code) {
    if (typeof code !== 'string' || code.trim() === '') {
      throw new GameError(ERROR.INVALID_STATE, 'Enter a room code.');
    }
    const room = this.store.get(code.trim().toUpperCase());
    if (!room) {
      throw new GameError(ERROR.INVALID_STATE, 'That room code does not exist. Check the code and try again.');
    }
    return room;
  }

  /** Room + seat for a socket, with identity verification. */
  requireSeat(room, playerId, sessionToken) {
    const seat = room.sessions.get(playerId);
    if (!seat) throw new GameError(ERROR.NOT_A_PLAYER, 'You are not a player in this room.');
    if (sessionToken && seat.sessionToken !== sessionToken) {
      throw new GameError(ERROR.NOT_A_PLAYER, 'Your session for this room is invalid. Rejoin with the room code.');
    }
    return seat;
  }

  requireHost(room, playerId) {
    if (room.hostPlayerId !== playerId) {
      throw new GameError(ERROR.NOT_YOUR_TURN, 'Only the host can do that.');
    }
  }

  /**
   * Bind a socket to a seat.
   *
   * `seat.socketId` stays the *primary* socket (newest wins, which is what
   * reconnect-after-tab-close needs), but every live socket is tracked so a
   * player with the game open in two tabs receives their own private events in
   * both. All of them belong to the same authenticated player, so no privacy
   * boundary is crossed.
   */
  bindSocket(room, playerId, socketId) {
    const seat = room.sessions.get(playerId);
    if (!seat) return null;

    if (seat.socketId && seat.socketId !== socketId) {
      this.socketIndex.delete(seat.socketId);
    }
    seat.socketId = socketId;
    seat.lastSeen = this.now();
    if (!(seat.socketIds instanceof Set)) seat.socketIds = new Set();
    seat.socketIds.add(socketId);
    this.socketIndex.set(socketId, { code: room.code, playerId });

    room.game = setPlayerConnection(room.game, playerId, true);
    return seat;
  }

  /**
   * Every socket id currently authenticated as this player in this room.
   * Used by the private probability channel; never by public broadcasts.
   */
  socketIdsFor(room, playerId) {
    const seat = room.sessions.get(playerId);
    if (!seat) return [];
    const ids = new Set();
    if (seat.socketIds instanceof Set) {
      for (const id of seat.socketIds) ids.add(id);
    }
    if (seat.socketId) ids.add(seat.socketId);
    return [...ids];
  }

  unbindSocket(socketId) {
    const membership = this.socketIndex.get(socketId);
    if (!membership) return null;
    this.socketIndex.delete(socketId);

    const room = this.store.get(membership.code);
    const seat = room?.sessions?.get(membership.playerId);
    if (seat?.socketIds instanceof Set) seat.socketIds.delete(socketId);
    return membership;
  }

  /** Player IDs in the room that are actually connected right now. */
  connectedCount(room) {
    return room.game.players.filter((p) => p.connected).length;
  }

  /* ---------------------------------------------------------------- */
  /* create / join / reconnect                                         */
  /* ---------------------------------------------------------------- */

  createRoom({ name, socketId }, socket) {
    if (this.store.size >= this.maxRooms) {
      throw new GameError(ERROR.INVALID_STATE, 'The server is at capacity. Try again shortly.');
    }

    let code = makeCode();
    let guard = 0;
    while (this.store.get(code)) {
      code = makeCode();
      guard += 1;
      if (guard > 50) throw new GameError(ERROR.INVALID_STATE, 'Could not allocate a room code. Try again.');
    }

    const playerId = randomUUID();
    const sessionToken = makeToken();

    let game = createGame({ mode: MODE.ONLINE, gameId: randomUUID() });
    game = addPlayer(game, { name, playerId, isHost: true, connected: true });

    const now = this.now();
    const room = {
      code,
      createdAt: now,
      lastActivityAt: now,
      hostPlayerId: playerId,
      game,
      /** playerId → { sessionToken, socketId, lastSeen, claimed } */
      sessions: new Map([[playerId, { sessionToken, socketId, lastSeen: now, claimed: true }]]),
    };

    this.store.set(code, room);
    this.bindSocket(room, playerId, socketId);
    return { room, playerId, sessionToken };
  }

  /**
   * Join a room before it starts. If the host pre-created an unclaimed seat with
   * the same name, the joiner claims it instead of creating a duplicate.
   */
  joinRoom({ roomCode, name, socketId }) {
    const room = this.requireRoom(roomCode);

    if (room.game.status === STATUS.ACTIVE || room.game.status === STATUS.COMPLETED) {
      throw new GameError(ERROR.GAME_ALREADY_STARTED, 'That game has already started. Ask the host for a new room.');
    }

    const normalised = String(name ?? '').trim().toLowerCase();
    const unclaimed = room.game.players.find((p) => {
      const seat = room.sessions.get(p.playerId);
      return (!seat || !seat.claimed) && p.name.trim().toLowerCase() === normalised && normalised !== '';
    });

    const playerId = unclaimed ? unclaimed.playerId : randomUUID();
    const sessionToken = makeToken();

    if (unclaimed) {
      // The seat already exists (host pre-created it): claim it rather than
      // adding a second player with the same name.
      const claimedName = parsePlayerName(name, {
        existingNames: room.game.players.map((p) => p.name),
        excludeName: unclaimed.name,
      });
      room.game = {
        ...room.game,
        players: room.game.players.map((p) =>
          p.playerId === playerId ? { ...p, name: claimedName } : p,
        ),
      };
      room.game = setPlayerConnection(room.game, playerId, true);
    } else {
      room.game = addPlayer(room.game, { name, playerId, connected: true });
    }
    room.sessions.set(playerId, {
      sessionToken,
      socketId,
      lastSeen: this.now(),
      claimed: true,
    });

    this.touch(room);
    this.bindSocket(room, playerId, socketId);
    return { room, playerId, sessionToken };
  }

  /** Restore an existing seat after a disconnect or page reload. */
  reconnect({ roomCode, playerId, sessionToken, socketId }) {
    const room = this.requireRoom(roomCode);
    const seat = this.requireSeat(room, playerId, sessionToken);

    if (!room.game.players.some((p) => p.playerId === playerId)) {
      throw new GameError(ERROR.PLAYER_NOT_FOUND, 'Your seat is no longer in this room.');
    }

    seat.claimed = true;
    this.bindSocket(room, playerId, socketId);
    this.touch(room);
    return { room, playerId, sessionToken: seat.sessionToken };
  }

  /* ---------------------------------------------------------------- */
  /* lobby mutations (pre-start only)                                  */
  /* ---------------------------------------------------------------- */

  setTarget({ roomCode, playerId, sessionToken, target }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);
    this.requireHost(room, playerId);
    room.game = setTarget(room.game, target);
    this.touch(room);
    return room;
  }

  /** Host pre-creates a seat for someone who has not connected yet. */
  addSeat({ roomCode, playerId, sessionToken, name }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);
    this.requireHost(room, playerId);
    if (room.game.status !== STATUS.WAITING) {
      throw new GameError(ERROR.GAME_ALREADY_STARTED);
    }

    const seatId = randomUUID();
    room.game = addPlayer(room.game, { name, playerId: seatId, connected: false });
    room.sessions.set(seatId, {
      sessionToken: makeToken(),
      socketId: null,
      lastSeen: this.now(),
      claimed: false,
    });
    this.touch(room);
    return room;
  }

  removePlayer({ roomCode, playerId, sessionToken, targetPlayerId }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);
    this.requireHost(room, playerId);

    if (targetPlayerId === playerId) {
      throw new GameError(ERROR.NOT_YOUR_TURN, 'The host cannot remove themselves. Leave the room instead.');
    }

    const seat = room.sessions.get(targetPlayerId);
    room.game = removePlayer(room.game, targetPlayerId);
    room.sessions.delete(targetPlayerId);
    if (seat?.socketId) this.socketIndex.delete(seat.socketId);
    this.touch(room);
    return { room, removedSocketId: seat?.socketId ?? null };
  }

  /** Voluntarily leave before the game starts; also usable mid-game (seat is kept). */
  leaveRoom({ roomCode, playerId }) {
    const room = this.requireRoom(roomCode);
    if (!room.game.players.some((p) => p.playerId === playerId)) return room;

    if (room.game.status === STATUS.WAITING || room.game.status === STATUS.LOBBY) {
      const seat = room.sessions.get(playerId);
      room.game = removePlayer(room.game, playerId);
      room.sessions.delete(playerId);
      if (seat?.socketId) this.socketIndex.delete(seat.socketId);

      if (room.hostPlayerId === playerId && room.game.players.length > 0) {
        const nextHost = room.game.players[0];
        room.hostPlayerId = nextHost.playerId;
        room.game = transferHost(room.game, nextHost.playerId);
      }
      this.touch(room);
      return room;
    }

    // Mid-game: keep the seat and score, just flag the connection.
    room.game = setPlayerConnection(room.game, playerId, false);
    const seat = room.sessions.get(playerId);
    if (seat) seat.socketId = null;
    this.touch(room);
    return room;
  }

  startGame({ roomCode, playerId, sessionToken }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);
    this.requireHost(room, playerId);
    room.game = startGame(room.game);
    this.touch(room);
    return room;
  }

  restartGame({ roomCode, playerId, sessionToken }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);
    this.requireHost(room, playerId);
    room.game = restartGame(room.game);
    this.touch(room);
    return room;
  }

  /* ---------------------------------------------------------------- */
  /* moves                                                             */
  /* ---------------------------------------------------------------- */

  /**
   * Server-authoritative move. The client supplies only a number (plus its own
   * identity for verification) — score, turn and winner are always derived here.
   */
  submitMove({ roomCode, playerId, sessionToken, number, expectedRevision }) {
    const room = this.requireRoom(roomCode);
    this.requireSeat(room, playerId, sessionToken);

    // One synchronous, all-or-nothing transition.
    room.game = applyMove(room.game, { playerId, number, expectedRevision });
    this.touch(room);
    return room;
  }

  /* ---------------------------------------------------------------- */
  /* connection bookkeeping                                            */
  /* ---------------------------------------------------------------- */

  markDisconnected(socketId) {
    const membership = this.unbindSocket(socketId);
    if (!membership) return null;

    const room = this.store.get(membership.code);
    if (!room) return null;

    const seat = room.sessions.get(membership.playerId);
    // Only clear the socket if no newer socket has taken over the seat.
    if (seat && seat.socketId === socketId) {
      seat.socketId = null;
      room.game = setPlayerConnection(room.game, membership.playerId, false);
    }
    return { room, playerId: membership.playerId };
  }

  /* ---------------------------------------------------------------- */
  /* channels / broadcast                                              */
  /* ---------------------------------------------------------------- */

  joinChannel(room, socket) {
    let set = this.channels.get(room.code);
    if (!set) {
      set = new Set();
      this.channels.set(room.code, set);
    }
    set.add(socket);
  }

  leaveChannel(code, socket) {
    const set = this.channels.get(code);
    if (!set) return;
    set.delete(socket);
    if (set.size === 0) this.channels.delete(code);
  }

  /** Public snapshot for a given recipient (same data for everyone by design). */
  snapshot(room) {
    return {
      roomCode: room.code,
      hostPlayerId: room.hostPlayerId,
      connectedCount: this.connectedCount(room),
      game: toPublicState(room.game),
      lastActivityAt: room.lastActivityAt,
    };
  }

  /* ---------------------------------------------------------------- */
  /* cleanup                                                           */
  /* ---------------------------------------------------------------- */

  /** Delete rooms that have been idle longer than the configured timeout. */
  sweep() {
    const cutoff = this.now() - this.inactivityMs;
    const removed = [];
    for (const room of this.store.values()) {
      if (room.lastActivityAt < cutoff) {
        this.store.delete(room.code);
        removed.push(room);
      }
    }
    return removed;
  }

  startSweeper(intervalMs = config.sweepIntervalMs, onExpire = () => {}) {
    if (this.sweeper) return this.sweeper;
    this.sweeper = setInterval(() => {
      for (const room of this.sweep()) onExpire(room);
    }, intervalMs);
    if (typeof this.sweeper.unref === 'function') this.sweeper.unref();
    return this.sweeper;
  }

  stop() {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
    this.store.rooms.clear();
    this.channels.clear();
    this.socketIndex.clear();
  }
}
