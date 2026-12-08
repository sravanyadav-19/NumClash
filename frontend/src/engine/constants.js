/**
 * Shared constants for the NumClash game engine.
 * This module is intentionally dependency-free so that the exact same rules run
 * in the browser (local mode) and on the server (authoritative online mode).
 */

/** Target options offered on the setup / waiting-room screens. */
export const PREDEFINED_TARGETS = Object.freeze([50, 100, 150, 200, 250, 300, 500, 1000]);

/** Lowest number a player may select on a turn. */
export const MIN_SELECTION = 1;

/** Highest number a player may select on a turn (further limited by the remaining score). */
export const MAX_SELECTION = 10;

/** Minimum number of players required to start a game. */
export const MIN_PLAYERS = 2;

/**
 * Upper bound for a custom target.
 *
 * The rules allow *any* positive integer; this ceiling is a pure resource guard
 * (a target of 10^15 would need 10^14 moves). It is deliberately far above any
 * realistic game and is surfaced to the user as a clear validation message.
 */
export const MAX_TARGET = 1_000_000;

/** Display-name constraints. Names are the only user data we ever store. */
export const MAX_NAME_LENGTH = 24;

/** Game lifecycle statuses. */
export const STATUS = Object.freeze({
  /** Local setup: players are being added, target is being chosen. */
  LOBBY: 'lobby',
  /** Online waiting room: players joined, host has not started yet. */
  WAITING: 'waiting',
  /** Moves are accepted. */
  ACTIVE: 'active',
  /** Someone reached the target exactly; no further moves are accepted. */
  COMPLETED: 'completed',
});

/** Game modes. */
export const MODE = Object.freeze({
  LOCAL: 'local',
  ONLINE: 'online',
});

/** Machine-readable error codes returned by engine validators. */
export const ERROR = Object.freeze({
  INVALID_TARGET: 'INVALID_TARGET',
  TARGET_TOO_LARGE: 'TARGET_TOO_LARGE',
  EMPTY_NAME: 'EMPTY_NAME',
  NAME_TOO_LONG: 'NAME_TOO_LONG',
  DUPLICATE_NAME: 'DUPLICATE_NAME',
  PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
  NOT_ENOUGH_PLAYERS: 'NOT_ENOUGH_PLAYERS',
  GAME_ALREADY_STARTED: 'GAME_ALREADY_STARTED',
  GAME_NOT_ACTIVE: 'GAME_NOT_ACTIVE',
  GAME_COMPLETED: 'GAME_COMPLETED',
  NOT_A_PLAYER: 'NOT_A_PLAYER',
  NOT_YOUR_TURN: 'NOT_YOUR_TURN',
  PLAYER_DISCONNECTED: 'PLAYER_DISCONNECTED',
  INVALID_NUMBER: 'INVALID_NUMBER',
  NUMBER_OUT_OF_RANGE: 'NUMBER_OUT_OF_RANGE',
  EXCEEDS_TARGET: 'EXCEEDS_TARGET',
  STALE_TURN: 'STALE_TURN',
  INVALID_STATE: 'INVALID_STATE',
});

/** Human-readable, user-facing messages. The UI never invents its own copy. */
export const ERROR_MESSAGES = Object.freeze({
  [ERROR.INVALID_TARGET]: 'Enter a whole number greater than 0 (e.g. 150).',
  [ERROR.TARGET_TOO_LARGE]: `Target must be ${MAX_TARGET.toLocaleString('en-US')} or less.`,
  [ERROR.EMPTY_NAME]: 'Player name cannot be empty.',
  [ERROR.NAME_TOO_LONG]: `Player name must be ${MAX_NAME_LENGTH} characters or fewer.`,
  [ERROR.DUPLICATE_NAME]: 'That name is already taken in this game.',
  [ERROR.PLAYER_NOT_FOUND]: 'That player is no longer in this game.',
  [ERROR.NOT_ENOUGH_PLAYERS]: `Add at least ${MIN_PLAYERS} players to start.`,
  [ERROR.GAME_ALREADY_STARTED]: 'The game has already started — players and target are locked.',
  [ERROR.GAME_NOT_ACTIVE]: 'The game has not started yet.',
  [ERROR.GAME_COMPLETED]: 'This game is over. Start a new game to play again.',
  [ERROR.NOT_A_PLAYER]: 'You are not a player in this game.',
  [ERROR.NOT_YOUR_TURN]: 'It is not your turn.',
  [ERROR.PLAYER_DISCONNECTED]: 'That player is disconnected.',
  [ERROR.INVALID_NUMBER]: 'Select a whole number.',
  [ERROR.NUMBER_OUT_OF_RANGE]: `Select a number between ${MIN_SELECTION} and ${MAX_SELECTION}.`,
  [ERROR.EXCEEDS_TARGET]: 'That number would exceed the target.',
  [ERROR.STALE_TURN]: 'That move was already played. Waiting for the latest game state.',
  [ERROR.INVALID_STATE]: 'The game is in an unexpected state. Please reload.',
});
