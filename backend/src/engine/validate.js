import {
  ERROR,
  ERROR_MESSAGES,
  MAX_NAME_LENGTH,
  MAX_SELECTION,
  MAX_TARGET,
  MIN_SELECTION,
  MIN_PLAYERS,
} from './constants.js';

/**
 * A validation failure that is safe to show to a human.
 * `code` lets clients branch on the failure, `message` is ready for display.
 */
export class GameError extends Error {
  constructor(code, message = ERROR_MESSAGES[code] ?? 'Something went wrong.') {
    super(message);
    this.name = 'GameError';
    this.code = code;
    this.isGameError = true;
  }

  toJSON() {
    return { code: this.code, message: this.message };
  }
}

export function isGameError(value) {
  return Boolean(value && value.isGameError);
}

const INTEGER_PATTERN = /^[+-]?\d+$/;
const DECIMAL_PATTERN = /^[+-]?(\d+\.\d*|\.\d+)$/;

/**
 * Normalise any user-supplied target into a validated integer.
 *
 * Accepts numbers and strings. Rejects empty strings, whitespace, decimals,
 * negatives, zero, non-numeric characters, non-finite numbers and anything
 * above MAX_TARGET — each with a specific message.
 *
 * @param {unknown} raw
 * @returns {number} a positive integer
 * @throws {GameError}
 */
export function parseTarget(raw) {
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) throw new GameError(ERROR.INVALID_TARGET);
    if (!Number.isInteger(raw)) throw new GameError(ERROR.INVALID_TARGET);
    return checkTargetBounds(raw);
  }

  if (typeof raw !== 'string') throw new GameError(ERROR.INVALID_TARGET);

  const value = raw.trim();
  if (value === '') throw new GameError(ERROR.INVALID_TARGET);

  // Explicit, friendlier messages for the common bad inputs.
  if (DECIMAL_PATTERN.test(value)) throw new GameError(ERROR.INVALID_TARGET);
  if (!INTEGER_PATTERN.test(value)) throw new GameError(ERROR.INVALID_TARGET);

  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new GameError(ERROR.INVALID_TARGET);

  return checkTargetBounds(parsed);
}

function checkTargetBounds(value) {
  if (!Number.isSafeInteger(value)) throw new GameError(ERROR.INVALID_TARGET);
  if (value <= 0) throw new GameError(ERROR.INVALID_TARGET);
  if (value > MAX_TARGET) throw new GameError(ERROR.TARGET_TOO_LARGE);
  return value;
}

/**
 * Validate + normalise a display name (trimmed, collapsed whitespace).
 * @param {unknown} raw
 * @param {{existingNames?: string[], excludeName?: string|null}} [opts]
 * @returns {string}
 * @throws {GameError}
 */
export function parsePlayerName(raw, opts = {}) {
  if (typeof raw !== 'string') throw new GameError(ERROR.EMPTY_NAME);

  const name = raw.replace(/\s+/g, ' ').trim();
  if (name === '') throw new GameError(ERROR.EMPTY_NAME);
  if (name.length > MAX_NAME_LENGTH) throw new GameError(ERROR.NAME_TOO_LONG);

  const { existingNames = [], excludeName = null } = opts;
  const lower = name.toLowerCase();
  const excluded = excludeName ? String(excludeName).trim().toLowerCase() : null;
  const clash = existingNames.some((other) => {
    const candidate = String(other).trim().toLowerCase();
    if (excluded && candidate === excluded) return false;
    return candidate === lower;
  });
  if (clash) throw new GameError(ERROR.DUPLICATE_NAME);

  return name;
}

/**
 * The numbers a player may legally choose right now.
 * @param {{targetNumber:number,currentScore:number}} state
 * @returns {{allowed:number[], disabled:number[]}}
 */
export function selectableRange({ targetNumber, currentScore }) {
  const remaining = targetNumber - currentScore;
  const allowed = [];
  const disabled = [];
  for (let n = MIN_SELECTION; n <= MAX_SELECTION; n += 1) {
    if (n <= remaining) allowed.push(n);
    else disabled.push(n);
  }
  return { allowed, disabled };
}

/**
 * Validate a chosen number against the current game state.
 * Does not consider player identity — that is a separate concern.
 * @param {number} raw
 * @param {{targetNumber:number,currentScore:number,status:string}} state
 * @returns {number}
 * @throws {GameError}
 */
export function parseSelection(raw, state) {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw)) {
    throw new GameError(ERROR.INVALID_NUMBER);
  }
  if (raw < MIN_SELECTION || raw > MAX_SELECTION) {
    throw new GameError(ERROR.NUMBER_OUT_OF_RANGE);
  }
  if (state.status === 'completed') throw new GameError(ERROR.GAME_COMPLETED);
  if (state.status !== 'active') throw new GameError(ERROR.GAME_NOT_ACTIVE);

  const remaining = state.targetNumber - state.currentScore;
  if (raw > remaining) throw new GameError(ERROR.EXCEEDS_TARGET);
  return raw;
}

/**
 * Assert that a game can begin (enough players, valid target, correct phase).
 * @throws {GameError}
 */
export function assertStartable(state) {
  if (state.status === 'active') throw new GameError(ERROR.GAME_ALREADY_STARTED);
  if (state.status === 'completed') throw new GameError(ERROR.GAME_COMPLETED);
  if (!Number.isInteger(state.targetNumber) || state.targetNumber <= 0) {
    throw new GameError(ERROR.INVALID_TARGET);
  }
  if (state.players.length < MIN_PLAYERS) throw new GameError(ERROR.NOT_ENOUGH_PLAYERS);
  return true;
}
