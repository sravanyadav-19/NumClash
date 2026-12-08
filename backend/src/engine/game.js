import {
  ERROR,
  MAX_SELECTION,
  MIN_PLAYERS,
  MIN_SELECTION,
  MODE,
  STATUS,
} from './constants.js';
import {
  GameError,
  assertStartable,
  parsePlayerName,
  parseSelection,
  parseTarget,
  selectableRange,
} from './validate.js';

/* ------------------------------------------------------------------ */
/* IDs                                                                 */
/* ------------------------------------------------------------------ */

let fallbackCounter = 0;

/**
 * Default ID factory. Injectable so tests can be deterministic and so a
 * deployment could swap in UUIDv7 / nanoid without touching game rules.
 */
export function defaultIdFactory(prefix = 'id') {
  fallbackCounter += 1;
  const random = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}${fallbackCounter.toString(36)}${random}`;
}

function idFactoryOf(options) {
  return typeof options?.idFactory === 'function' ? options.idFactory : defaultIdFactory;
}

function clockOf(options) {
  return typeof options?.now === 'function' ? options.now : () => Date.now();
}

/* ------------------------------------------------------------------ */
/* Internal guards                                                     */
/* ------------------------------------------------------------------ */

function assertEditable(state) {
  if (state.status === STATUS.ACTIVE) {
    throw new GameError(ERROR.GAME_ALREADY_STARTED);
  }
  if (state.status === STATUS.COMPLETED) {
    throw new GameError(ERROR.GAME_COMPLETED);
  }
}

function findPlayer(state, playerId) {
  return state.players.find((p) => p.playerId === playerId) ?? null;
}

function activePlayer(state) {
  return state.players[state.currentPlayerIndex] ?? null;
}

function reindex(players) {
  return players.map((player, index) => ({ ...player, position: index }));
}

/* ------------------------------------------------------------------ */
/* Creation                                                            */
/* ------------------------------------------------------------------ */

/**
 * Create an empty game shell.
 *
 * @param {object} [options]
 * @param {'local'|'online'} [options.mode]
 * @param {number|string} [options.targetNumber] optional initial target
 * @param {string} [options.gameId]
 * @param {() => string} [options.idFactory]
 * @param {() => number} [options.now]
 * @returns {object} game state
 */
export function createGame(options = {}) {
  const mode = options.mode === MODE.ONLINE ? MODE.ONLINE : MODE.LOCAL;
  const newId = idFactoryOf(options);
  const now = clockOf(options)();

  const state = {
    gameId: options.gameId ?? newId('game'),
    mode,
    targetNumber: null,
    currentScore: 0,
    remainingScore: 0,
    players: [],
    currentPlayerIndex: 0,
    moveHistory: [],
    status: mode === MODE.ONLINE ? STATUS.WAITING : STATUS.LOBBY,
    winner: null,
    lastMove: null,
    /** Bumped on every accepted move — used to reject duplicate submissions. */
    turnRevision: 0,
    /** Incremented by restartGame so clients can tell rounds apart. */
    round: 1,
    createdAt: now,
    updatedAt: now,
  };

  if (options.targetNumber !== undefined && options.targetNumber !== null && options.targetNumber !== '') {
    return setTarget(state, options.targetNumber, options);
  }
  return state;
}

/* ------------------------------------------------------------------ */
/* Players                                                             */
/* ------------------------------------------------------------------ */

/**
 * Add a player. Only allowed before the game starts.
 * @returns {object} new state
 * @throws {GameError}
 */
export function addPlayer(state, input = {}, options = {}) {
  assertEditable(state);

  const name = parsePlayerName(input.name, {
    existingNames: state.players.map((p) => p.name),
  });
  const newId = idFactoryOf(options);
  const now = clockOf(options)();
  const playerId = input.playerId ?? newId('player');

  if (findPlayer(state, playerId)) {
    throw new GameError(ERROR.DUPLICATE_NAME, 'That player is already in this game.');
  }

  const player = {
    playerId,
    name,
    position: state.players.length,
    connected: input.connected !== false,
    isHost: Boolean(input.isHost) && state.players.every((p) => !p.isHost),
    totalMoves: 0,
    numbersSelected: [],
    joinedAt: now,
  };

  return {
    ...state,
    players: reindex([...state.players, player]),
    updatedAt: now,
  };
}

/**
 * Remove a player by ID. Only allowed before the game starts; keeps positions
 * contiguous so turn order stays well defined.
 */
export function removePlayer(state, playerId, options = {}) {
  assertEditable(state);
  const target = findPlayer(state, playerId);
  if (!target) throw new GameError(ERROR.PLAYER_NOT_FOUND);

  const remaining = state.players.filter((p) => p.playerId !== playerId);
  let nextPlayers = reindex(remaining);

  // If the host seat is vacated and other players remain, promote the earliest.
  if (target.isHost && nextPlayers.length > 0 && nextPlayers.every((p) => !p.isHost)) {
    nextPlayers = nextPlayers.map((p, index) => (index === 0 ? { ...p, isHost: true } : p));
  }

  return {
    ...state,
    players: nextPlayers,
    updatedAt: clockOf(options)(),
  };
}

/**
 * Rename a player before the game starts (host editing the roster).
 */
export function renamePlayer(state, playerId, rawName, options = {}) {
  assertEditable(state);
  const target = findPlayer(state, playerId);
  if (!target) throw new GameError(ERROR.PLAYER_NOT_FOUND);

  const name = parsePlayerName(rawName, {
    existingNames: state.players.map((p) => p.name),
    excludeName: target.name,
  });

  return {
    ...state,
    players: state.players.map((p) => (p.playerId === playerId ? { ...p, name } : p)),
    updatedAt: clockOf(options)(),
  };
}

/**
 * Mark a player connected/disconnected. Never mutates score, turn or history.
 */
export function setPlayerConnection(state, playerId, connected, options = {}) {
  const target = findPlayer(state, playerId);
  if (!target) throw new GameError(ERROR.PLAYER_NOT_FOUND);
  if (target.connected === connected) return state;
  return {
    ...state,
    players: state.players.map((p) => (p.playerId === playerId ? { ...p, connected } : p)),
    updatedAt: clockOf(options)(),
  };
}

/** Promote a player to host (used when the online host leaves). */
export function transferHost(state, playerId, options = {}) {
  const target = findPlayer(state, playerId);
  if (!target) throw new GameError(ERROR.PLAYER_NOT_FOUND);
  return {
    ...state,
    players: state.players.map((p) => ({ ...p, isHost: p.playerId === playerId })),
    updatedAt: clockOf(options)(),
  };
}

/* ------------------------------------------------------------------ */
/* Target                                                              */
/* ------------------------------------------------------------------ */

/**
 * Set the target. Allowed only before the game starts.
 * @param {unknown} rawTarget string or number, validated via parseTarget
 */
export function setTarget(state, rawTarget, options = {}) {
  assertEditable(state);
  const targetNumber = parseTarget(rawTarget);
  return {
    ...state,
    targetNumber,
    remainingScore: targetNumber - state.currentScore,
    updatedAt: clockOf(options)(),
  };
}

/* ------------------------------------------------------------------ */
/* Lifecycle                                                           */
/* ------------------------------------------------------------------ */

/** Lock players + target and begin play. */
export function startGame(state, options = {}) {
  assertStartable(state);
  const now = clockOf(options)();
  return {
    ...state,
    status: STATUS.ACTIVE,
    currentScore: 0,
    remainingScore: state.targetNumber,
    currentPlayerIndex: 0,
    moveHistory: [],
    winner: null,
    lastMove: null,
    players: state.players.map((p) => ({
      ...p,
      totalMoves: 0,
      numbersSelected: [],
      position: p.position,
    })),
    startedAt: now,
    updatedAt: now,
  };
}

/**
 * Reset for a new round: same room, same players and turn order, fresh score
 * and history. Target is preserved as the default but may be changed again
 * because the game returns to the lobby/waiting phase.
 */
export function restartGame(state, options = {}) {
  const now = clockOf(options)();
  return {
    ...state,
    status: state.mode === MODE.ONLINE ? STATUS.WAITING : STATUS.LOBBY,
    currentScore: 0,
    remainingScore: state.targetNumber ?? 0,
    currentPlayerIndex: 0,
    moveHistory: [],
    winner: null,
    lastMove: null,
    round: state.round + 1,
    players: state.players.map((p) => ({
      ...p,
      totalMoves: 0,
      numbersSelected: [],
    })),
    updatedAt: now,
  };
}

/* ------------------------------------------------------------------ */
/* Moves                                                               */
/* ------------------------------------------------------------------ */

/**
 * Full move validation. Pure — no mutation, no I/O.
 *
 * Checks, in order: game active, player membership, active-player identity,
 * (online) connection, integer range 1–10, duplicate/stale revision,
 * and that the number does not exceed the remaining score.
 *
 * @returns {{ok:true, number:number, newScore:number, isWinning:boolean}}
 * @throws {GameError}
 */
export function validateMove(state, input = {}) {
  if (!state || typeof state !== 'object') throw new GameError(ERROR.INVALID_STATE);
  if (state.status === STATUS.COMPLETED) throw new GameError(ERROR.GAME_COMPLETED);
  if (state.status !== STATUS.ACTIVE) throw new GameError(ERROR.GAME_NOT_ACTIVE);

  const { playerId, number, expectedRevision } = input;

  if (typeof playerId !== 'string' || playerId === '') throw new GameError(ERROR.NOT_A_PLAYER);
  const player = findPlayer(state, playerId);
  if (!player) throw new GameError(ERROR.NOT_A_PLAYER);

  if (state.mode === MODE.ONLINE && player.connected === false) {
    throw new GameError(ERROR.PLAYER_DISCONNECTED, 'Reconnect before playing your turn.');
  }

  // Duplicate / stale submission guard. Checked before turn identity so a
  // replayed frame is reported as a duplicate rather than a confusing
  // out-of-turn error.
  if (expectedRevision !== undefined && expectedRevision !== null) {
    if (!Number.isInteger(expectedRevision) || expectedRevision !== state.turnRevision) {
      throw new GameError(ERROR.STALE_TURN);
    }
  }

  const currentPlayer = activePlayer(state);
  if (!currentPlayer) throw new GameError(ERROR.INVALID_STATE);
  if (currentPlayer.playerId !== playerId) throw new GameError(ERROR.NOT_YOUR_TURN);

  const selected = parseSelection(number, state);
  const newScore = state.currentScore + selected;

  return {
    ok: true,
    number: selected,
    newScore,
    isWinning: newScore === state.targetNumber,
  };
}

/**
 * Apply a move and return a brand-new state object. Throws on any invalid move,
 * so this doubles as the authoritative mutation for online play.
 *
 * Turn advancement, score, per-player counters, history and winner are all
 * derived here — the client never supplies them.
 */
export function applyMove(state, input = {}, options = {}) {
  const result = validateMove(state, input);
  const now = clockOf(options)();
  const newId = idFactoryOf(options);

  const move = {
    moveId: newId('move'),
    playerId: input.playerId,
    playerName: findPlayer(state, input.playerId).name,
    selectedNumber: result.number,
    previousScore: state.currentScore,
    newScore: result.newScore,
    turnNumber: state.moveHistory.length + 1,
    round: state.round,
    timestamp: now,
  };

  const players = state.players.map((player) =>
    player.playerId === input.playerId
      ? {
          ...player,
          totalMoves: player.totalMoves + 1,
          numbersSelected: [...player.numbersSelected, result.number],
        }
      : player,
  );

  const isComplete = result.isWinning;
  const nextIndex = isComplete
    ? state.currentPlayerIndex
    : (state.currentPlayerIndex + 1) % state.players.length;

  const winner = isComplete
    ? {
        playerId: input.playerId,
        name: move.playerName,
        finalScore: result.newScore,
        targetNumber: state.targetNumber,
        totalMoves: (findPlayer(state, input.playerId).totalMoves ?? 0) + 1,
        round: state.round,
      }
    : null;

  return {
    ...state,
    players,
    currentScore: result.newScore,
    remainingScore: state.targetNumber - result.newScore,
    currentPlayerIndex: nextIndex,
    moveHistory: [...state.moveHistory, move],
    lastMove: move,
    status: isComplete ? STATUS.COMPLETED : state.status,
    winner,
    turnRevision: state.turnRevision + 1,
    updatedAt: now,
  };
}

/* ------------------------------------------------------------------ */
/* Derived helpers (shared by UI and server)                           */
/* ------------------------------------------------------------------ */

export function getActivePlayer(state) {
  return activePlayer(state);
}

export function getRemaining(state) {
  return Math.max(0, state.targetNumber - state.currentScore);
}

export function getSelectable(state) {
  return selectableRange({
    targetNumber: state.targetNumber ?? 0,
    currentScore: state.currentScore,
  });
}

export function getWinner(state) {
  return state.winner ?? null;
}

export function isComplete(state) {
  return state.status === STATUS.COMPLETED;
}

export function getProgress(state) {
  if (!state.targetNumber) return 0;
  return Math.min(1, state.currentScore / state.targetNumber);
}

/**
 * Can this player legally play `number` right now?
 * Mirrors validateMove but never throws — used to enable/disable UI.
 */
export function canPlayerMove(state, playerId, number) {
  try {
    validateMove(state, { playerId, number });
    return true;
  } catch {
    return false;
  }
}

/** Does the state allow the given player to act at all? */
export function isPlayersTurn(state, playerId) {
  if (!state || state.status !== STATUS.ACTIVE) return false;
  const player = activePlayer(state);
  if (!player || player.playerId !== playerId) return false;
  return state.mode !== MODE.ONLINE || player.connected !== false;
}

/**
 * Shape sent to clients. Everything here is safe to broadcast: it contains no
 * session tokens and no server internals. Copied defensively so a client can
 * never mutate room state by reference.
 */
export function toPublicState(state) {
  return {
    gameId: state.gameId,
    mode: state.mode,
    targetNumber: state.targetNumber,
    currentScore: state.currentScore,
    remainingScore: state.remainingScore,
    players: state.players.map((p) => ({
      playerId: p.playerId,
      name: p.name,
      position: p.position,
      connected: p.connected,
      isHost: p.isHost,
      totalMoves: p.totalMoves,
      numbersSelected: [...p.numbersSelected],
    })),
    currentPlayerIndex: state.currentPlayerIndex,
    currentPlayerId: activePlayer(state)?.playerId ?? null,
    moveHistory: state.moveHistory.map((m) => ({ ...m })),
    status: state.status,
    winner: state.winner ? { ...state.winner } : null,
    lastMove: state.lastMove ? { ...state.lastMove } : null,
    turnRevision: state.turnRevision,
    round: state.round,
    selectable: getSelectable(state),
    progress: getProgress(state),
    createdAt: state.createdAt,
    startedAt: state.startedAt ?? null,
    updatedAt: state.updatedAt,
  };
}

/**
 * Defensive invariant check — used by tests and the server's health endpoint.
 * @returns {string[]} list of violations (empty when healthy)
 */
export function checkInvariants(state) {
  const problems = [];
  if (state.currentScore < 0) problems.push('negative score');
  if (state.currentScore > (state.targetNumber ?? 0)) problems.push('score exceeds target');
  if (state.players.length > 0 && state.status === STATUS.ACTIVE) {
    if (state.currentPlayerIndex < 0 || state.currentPlayerIndex >= state.players.length) {
      problems.push('currentPlayerIndex out of bounds');
    }
  }
  if (state.status === STATUS.ACTIVE && state.players.length < MIN_PLAYERS) {
    problems.push('active game with fewer than the minimum players');
  }
  state.players.forEach((p, index) => {
    if (p.position !== index) problems.push(`player ${p.name} has a stale position`);
    if (p.numbersSelected.length !== p.totalMoves) {
      problems.push(`player ${p.name} move counters disagree`);
    }
  });
  const sum = state.moveHistory.reduce((acc, m) => acc + m.selectedNumber, 0);
  if (sum !== state.currentScore) problems.push('move history does not sum to the score');
  if (state.status === STATUS.COMPLETED) {
    if (!state.winner) problems.push('completed game without a winner');
    else if (state.currentScore !== state.targetNumber) problems.push('winner without an exact target');
  }
  return problems;
}

export const SELECTION_BOUNDS = Object.freeze({
  min: MIN_SELECTION,
  max: MAX_SELECTION,
});
