import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ERROR,
  GameError,
  MAX_SELECTION,
  MAX_TARGET,
  PREDEFINED_TARGETS,
  STATUS,
  addPlayer,
  applyMove,
  canPlayerMove,
  checkInvariants,
  createGame,
  getSelectable,
  isPlayersTurn,
  parseTarget,
  removePlayer,
  restartGame,
  setTarget,
  startGame,
  toPublicState,
  validateMove,
} from './index.js';

/* ---------------------------------------------------------------- */
/* helpers                                                           */
/* ---------------------------------------------------------------- */

let seq = 0;
const idFactory = (prefix = 'id') => `${prefix}-${++seq}`;

const newGame = (opts = {}) => createGame({ idFactory, ...opts });

function gameWith(names, target, mode = 'local') {
  let state = createGame({ mode, idFactory, targetNumber: target });
  for (const name of names) state = addPlayer(state, { name });
  return startGame(state);
}

/** Play a list of selections, asserting each is legal first. */
function play(state, numbers) {
  let current = state;
  for (const number of numbers) {
    const playerId = current.players[current.currentPlayerIndex].playerId;
    assert.ok(
      canPlayerMove(current, playerId, number),
      `expected ${number} to be legal for ${playerId} at score ${current.currentScore}`,
    );
    current = applyMove(current, { playerId, number });
  }
  return current;
}

function errorCode(fn) {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof GameError, `expected GameError, got ${err?.name}: ${err?.message}`);
    return err.code;
  }
  return null;
}

/* ---------------------------------------------------------------- */
/* target validation                                                 */
/* ---------------------------------------------------------------- */

test('every predefined target is accepted and stored verbatim', () => {
  for (const target of PREDEFINED_TARGETS) {
    const state = setTarget(newGame(), target);
    assert.equal(state.targetNumber, target);
    assert.equal(state.remainingScore, target);
  }
  assert.deepEqual([...PREDEFINED_TARGETS], [50, 100, 150, 200, 250, 300, 500, 1000]);
});

test('arbitrary custom targets work, not just the presets', () => {
  for (const target of [1, 2, 3, 7, 13, 97, 123, 999, 1234, 4096]) {
    const state = gameWith(['A', 'B'], target);
    assert.equal(state.targetNumber, target);
    assert.equal(state.status, STATUS.ACTIVE);
  }
});

test('string targets are parsed and trimmed', () => {
  assert.equal(parseTarget('150'), 150);
  assert.equal(parseTarget('  007  '), 7);
  assert.equal(parseTarget('+12'), 12);
});

test('invalid targets are rejected with specific codes', () => {
  const bad = ['', '   ', '0', '-5', '4.5', '.5', '5.', 'abc', '1e3', 'NaN', 'Infinity', null, undefined, {}, [], true];
  for (const value of bad) {
    assert.equal(errorCode(() => parseTarget(value)), ERROR.INVALID_TARGET, `value: ${String(value)}`);
  }
  for (const value of [0, -1, 1.5, NaN, Infinity]) {
    assert.equal(errorCode(() => parseTarget(value)), ERROR.INVALID_TARGET, `value: ${value}`);
  }
  assert.equal(errorCode(() => parseTarget(MAX_TARGET + 1)), ERROR.TARGET_TOO_LARGE);
  assert.equal(errorCode(() => parseTarget('999999999999999999999')), ERROR.INVALID_TARGET);
});

test('target cannot change once the game started', () => {
  const state = gameWith(['A', 'B'], 100);
  assert.equal(errorCode(() => setTarget(state, 200)), ERROR.GAME_ALREADY_STARTED);
});

/* ---------------------------------------------------------------- */
/* player management                                                 */
/* ---------------------------------------------------------------- */

test('players get ids, positions, counters and unique names', () => {
  let state = newGame();
  state = addPlayer(state, { name: '  Ada  ' });
  state = addPlayer(state, { name: 'Grace' });
  state = addPlayer(state, { name: 'Alan' });

  assert.equal(state.players.length, 3);
  assert.deepEqual(state.players.map((p) => p.position), [0, 1, 2]);
  assert.deepEqual(state.players.map((p) => p.name), ['Ada', 'Grace', 'Alan']);
  assert.equal(new Set(state.players.map((p) => p.playerId)).size, 3);
  assert.ok(state.players.every((p) => p.totalMoves === 0 && p.numbersSelected.length === 0));
});

test('names are validated', () => {
  let state = newGame();
  state = addPlayer(state, { name: 'Ada' });
  assert.equal(errorCode(() => addPlayer(state, { name: '' })), ERROR.EMPTY_NAME);
  assert.equal(errorCode(() => addPlayer(state, { name: '   ' })), ERROR.EMPTY_NAME);
  assert.equal(errorCode(() => addPlayer(state, { name: 'ada' })), ERROR.DUPLICATE_NAME);
  assert.equal(errorCode(() => addPlayer(state, { name: 'x'.repeat(25) })), ERROR.NAME_TOO_LONG);
});

test('removing a player keeps positions contiguous and promotes a host', () => {
  let state = newGame({ mode: 'online' });
  state = addPlayer(state, { name: 'Host', isHost: true });
  state = addPlayer(state, { name: 'Two' });
  state = addPlayer(state, { name: 'Three' });

  const two = state.players[1];
  state = removePlayer(state, two.playerId);
  assert.deepEqual(state.players.map((p) => p.name), ['Host', 'Three']);
  assert.deepEqual(state.players.map((p) => p.position), [0, 1]);

  state = removePlayer(state, state.players[0].playerId);
  assert.equal(state.players[0].isHost, true, 'earliest remaining player becomes host');
});

test('players cannot be added or removed mid-game', () => {
  const state = gameWith(['A', 'B'], 100);
  assert.equal(errorCode(() => addPlayer(state, { name: 'C' })), ERROR.GAME_ALREADY_STARTED);
  assert.equal(
    errorCode(() => removePlayer(state, state.players[0].playerId)),
    ERROR.GAME_ALREADY_STARTED,
  );
});

test('starting needs two players and a valid target', () => {
  let one = addPlayer(newGame({ targetNumber: 100 }), { name: 'Solo' });
  assert.equal(errorCode(() => startGame(one)), ERROR.NOT_ENOUGH_PLAYERS);

  let noTarget = addPlayer(addPlayer(newGame(), { name: 'A' }), { name: 'B' });
  assert.equal(errorCode(() => startGame(noTarget)), ERROR.INVALID_TARGET);
});

test('supports many players with no hard-coded max in the engine', () => {
  const names = Array.from({ length: 12 }, (_, i) => `P${i + 1}`);
  const state = gameWith(names, 100);
  assert.equal(state.players.length, 12);
  assert.equal(isPlayersTurn(state, state.players[11].playerId), false);
  assert.equal(isPlayersTurn(state, state.players[0].playerId), true);
});

/* ---------------------------------------------------------------- */
/* selectable range / disabled numbers                               */
/* ---------------------------------------------------------------- */

test('selectable range narrows as the score approaches the target', () => {
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 0 }).allowed, [1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 95 }).allowed, [1, 2, 3, 4, 5]);
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 95 }).disabled, [6, 7, 8, 9, 10]);
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 97 }).allowed, [1, 2, 3]);
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 99 }).allowed, [1]);
  assert.deepEqual(getSelectable({ targetNumber: 100, currentScore: 99 }).disabled, [2,3,4,5,6,7,8,9,10]);
});

test('numbers above the remaining score are rejected by the engine', () => {
  let state = gameWith(['A', 'B'], 100);
  state = play(state, [10, 10, 10, 10, 10, 10, 10, 10, 10]); // score 90, remaining 10
  assert.equal(state.currentScore, 90);
  assert.equal(state.remainingScore, 10);
  const mover = state.players[state.currentPlayerIndex].playerId;

  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: 11 })), ERROR.NUMBER_OUT_OF_RANGE);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: 0 })), ERROR.NUMBER_OUT_OF_RANGE);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: -3 })), ERROR.NUMBER_OUT_OF_RANGE);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: 2.5 })), ERROR.INVALID_NUMBER);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: '5' })), ERROR.INVALID_NUMBER);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: NaN })), ERROR.INVALID_NUMBER);
  assert.equal(errorCode(() => applyMove(state, { playerId: mover })), ERROR.INVALID_NUMBER);

  // Exactly reaching the target is legal.
  state = applyMove(state, { playerId: mover, number: 10 });
  assert.equal(state.status, STATUS.COMPLETED);
  assert.equal(state.currentScore, 100);

  // With a small remaining score, anything above it is rejected.
  let s2 = gameWith(['A', 'B'], 100);
  s2 = play(s2, [10, 10, 10, 10, 10, 10, 10, 10, 10, 5]); // 95, remaining 5
  assert.equal(s2.currentScore, 95);
  const mover2 = s2.players[s2.currentPlayerIndex].playerId;
  for (const n of [6, 7, 8, 9, 10]) {
    assert.equal(errorCode(() => applyMove(s2, { playerId: mover2, number: n })), ERROR.EXCEEDS_TARGET, `n=${n}`);
  }
  for (const n of [1, 2, 3, 4, 5]) {
    assert.ok(canPlayerMove(s2, mover2, n), `n=${n} should be selectable`);
  }
});

test('only numbers 1..10 exist even when the target is huge', () => {
  const state = gameWith(['A', 'B'], 100000);
  assert.deepEqual(getSelectable(state).allowed, [1,2,3,4,5,6,7,8,9,10]);
  assert.deepEqual(getSelectable(state).disabled, []);
  const mover = state.players[0].playerId;
  assert.equal(errorCode(() => applyMove(state, { playerId: mover, number: 11 })), ERROR.NUMBER_OUT_OF_RANGE);
  assert.equal(MAX_SELECTION, 10);
});

/* ---------------------------------------------------------------- */
/* turn rotation                                                     */
/* ---------------------------------------------------------------- */

test('turns rotate in fixed order and wrap to the first player', () => {
  let state = gameWith(['A', 'B', 'C'], 1000);
  const order = state.players.map((p) => p.playerId);

  for (let i = 0; i < 9; i += 1) {
    assert.equal(state.players[state.currentPlayerIndex].playerId, order[i % 3]);
    state = applyMove(state, { playerId: order[i % 3], number: 1 });
  }
  assert.equal(state.currentScore, 9);
  assert.equal(state.currentPlayerIndex, 0);
});

test('out-of-turn moves are rejected', () => {
  const state = gameWith(['A', 'B'], 100);
  const notTheirTurn = state.players[1].playerId;
  assert.equal(errorCode(() => applyMove(state, { playerId: notTheirTurn, number: 3 })), ERROR.NOT_YOUR_TURN);
  assert.equal(canPlayerMove(state, notTheirTurn, 3), false);
});

test('unknown players cannot move', () => {
  const state = gameWith(['A', 'B'], 100);
  assert.equal(errorCode(() => applyMove(state, { playerId: 'ghost', number: 3 })), ERROR.NOT_A_PLAYER);
  assert.equal(errorCode(() => applyMove(state, { number: 3 })), ERROR.NOT_A_PLAYER);
});

test('per-player move counters and number lists are tracked', () => {
  let state = gameWith(['A', 'B'], 100);
  state = play(state, [4, 5, 6]);
  const [a, b] = state.players;
  assert.equal(a.totalMoves, 2);
  assert.deepEqual(a.numbersSelected, [4, 6]);
  assert.equal(b.totalMoves, 1);
  assert.deepEqual(b.numbersSelected, [5]);
  assert.deepEqual(checkInvariants(state), []);
});

test('duplicate submissions are rejected via turn revision', () => {
  const state = gameWith(['A', 'B'], 100, 'online');
  const mover = state.players[0].playerId;
  const after = applyMove(state, { playerId: mover, number: 5, expectedRevision: state.turnRevision });

  // Same payload replayed against the new state → stale
  assert.equal(
    errorCode(() => applyMove(after, { playerId: mover, number: 5, expectedRevision: state.turnRevision })),
    ERROR.STALE_TURN,
  );
  // And the player who just moved is no longer active anyway
  assert.equal(errorCode(() => applyMove(after, { playerId: mover, number: 5 })), ERROR.NOT_YOUR_TURN);
});

/* ---------------------------------------------------------------- */
/* exact-win logic                                                   */
/* ---------------------------------------------------------------- */

test('winner is declared only on an exact target hit', () => {
  let state = gameWith(['A', 'B'], 30);
  state = play(state, [9, 9, 9]); // 27, and the turn has rotated to B
  assert.equal(state.currentScore, 27);
  assert.equal(state.players[state.currentPlayerIndex].name, 'B');
  assert.equal(canPlayerMove(state, state.players[1].playerId, 3), true);
  assert.equal(canPlayerMove(state, state.players[1].playerId, 4), false);
  assert.equal(canPlayerMove(state, state.players[0].playerId, 3), false, 'A is no longer active');

  state = applyMove(state, { playerId: state.players[1].playerId, number: 3 });
  assert.equal(state.status, STATUS.COMPLETED);
  assert.equal(state.currentScore, 30);
  assert.equal(state.remainingScore, 0);
  assert.equal(state.winner.name, 'B');
  assert.equal(state.winner.finalScore, 30);
  assert.deepEqual(checkInvariants(state), []);
});

test('no moves are accepted after the game completes', () => {
  let state = gameWith(['A', 'B'], 10);
  state = applyMove(state, { playerId: state.players[0].playerId, number: 10 });
  assert.equal(state.status, STATUS.COMPLETED);

  for (const player of state.players) {
    for (const n of [1, 5, 10]) {
      assert.equal(errorCode(() => applyMove(state, { playerId: player.playerId, number: n })), ERROR.GAME_COMPLETED);
      assert.equal(canPlayerMove(state, player.playerId, n), false);
    }
  }
  assert.equal(isPlayersTurn(state, state.players[0].playerId), false);
});

test('state is immutable — applyMove returns a new object', () => {
  const state = gameWith(['A', 'B'], 50);
  const snapshot = JSON.parse(JSON.stringify(state));
  const next = applyMove(state, { playerId: state.players[0].playerId, number: 7 });
  assert.notEqual(next, state);
  assert.deepEqual(JSON.parse(JSON.stringify(state)), snapshot, 'original state untouched');
  assert.notEqual(next.players, state.players);
  assert.notEqual(next.moveHistory, state.moveHistory);
});

test('replaying the spec example produces Player 3 as the winner', () => {
  let state = gameWith(['Player 1', 'Player 2', 'Player 3'], 100);
  const moves = [8,10,5,9,7,10,6,10,8,10,7,10];
  state = play(state, moves);
  assert.equal(state.currentScore, 100);
  assert.equal(state.winner.name, 'Player 3');
  assert.equal(state.moveHistory.length, 12);
  assert.deepEqual(
    state.moveHistory.map((m) => [m.turnNumber, m.playerName, m.selectedNumber, m.newScore]),
    [
      [1, 'Player 1', 8, 8], [2, 'Player 2', 10, 18], [3, 'Player 3', 5, 23],
      [4, 'Player 1', 9, 32], [5, 'Player 2', 7, 39], [6, 'Player 3', 10, 49],
      [7, 'Player 1', 6, 55], [8, 'Player 2', 10, 65], [9, 'Player 3', 8, 73],
      [10, 'Player 1', 10, 83], [11, 'Player 2', 7, 90], [12, 'Player 3', 10, 100],
    ],
  );
  assert.deepEqual(checkInvariants(state), []);
});

test('a full game reaches an exact win for every predefined target', () => {
  for (const target of PREDEFINED_TARGETS) {
    let state = gameWith(['A', 'B', 'C'], target);
    let guard = 0;
    while (state.status !== STATUS.COMPLETED) {
      guard += 1;
      assert.ok(guard <= target + 5, 'game must terminate');
      const mover = state.players[state.currentPlayerIndex].playerId;
      const { allowed } = getSelectable(state);
      assert.ok(allowed.length > 0, 'a legal move always exists');
      state = applyMove(state, { playerId: mover, number: allowed[allowed.length - 1] });
      assert.deepEqual(checkInvariants(state), []);
    }
    assert.equal(state.currentScore, target, `target ${target} reached exactly`);
    assert.ok(state.winner, `target ${target} has a winner`);
    assert.equal(state.remainingScore, 0);
  }
});

test('every target from 1..200 yields an exact win and never overshoots', () => {
  for (let target = 1; target <= 200; target += 1) {
    let state = gameWith(['A', 'B'], target);
    while (state.status !== STATUS.COMPLETED) {
      assert.ok(state.currentScore < target, 'always playable while below target');
      const mover = state.players[state.currentPlayerIndex].playerId;
      const { allowed } = getSelectable(state);
      state = applyMove(state, { playerId: mover, number: allowed[0] });
      assert.ok(state.currentScore <= target, 'never exceeds the target');
    }
    assert.equal(state.currentScore, target);
  }
});

/* ---------------------------------------------------------------- */
/* restart                                                           */
/* ---------------------------------------------------------------- */

test('restart resets score and history but keeps players and order', () => {
  let state = gameWith(['A', 'B', 'C'], 50);
  state = play(state, [10, 10, 10, 10, 10]); // 50 → C wins
  assert.equal(state.status, STATUS.COMPLETED);
  const order = state.players.map((p) => p.playerId);
  const round = state.round;

  state = restartGame(state);
  assert.equal(state.status, STATUS.LOBBY);
  assert.equal(state.currentScore, 0);
  assert.equal(state.remainingScore, 50);
  assert.equal(state.currentPlayerIndex, 0);
  assert.deepEqual(state.moveHistory, []);
  assert.equal(state.winner, null);
  assert.equal(state.round, round + 1);
  assert.deepEqual(state.players.map((p) => p.playerId), order);
  assert.ok(state.players.every((p) => p.totalMoves === 0 && p.numbersSelected.length === 0));

  // Target is unlocked again after restart, players are still editable.
  state = setTarget(state, 250);
  assert.equal(state.targetNumber, 250);
  state = startGame(state);
  assert.equal(state.status, STATUS.ACTIVE);
  assert.equal(state.remainingScore, 250);
});

test('online restart returns to the waiting room', () => {
  let state = createGame({ mode: 'online', idFactory, targetNumber: 20 });
  state = addPlayer(state, { name: 'A', isHost: true });
  state = addPlayer(state, { name: 'B' });
  assert.equal(state.status, STATUS.WAITING);
  assert.equal(errorCode(() => applyMove(state, { playerId: state.players[0].playerId, number: 1 })), ERROR.GAME_NOT_ACTIVE);

  state = startGame(state);
  state = applyMove(state, { playerId: state.players[0].playerId, number: 10 });
  state = applyMove(state, { playerId: state.players[1].playerId, number: 10 });
  assert.equal(state.status, STATUS.COMPLETED);
  state = restartGame(state);
  assert.equal(state.status, STATUS.WAITING);
});

/* ---------------------------------------------------------------- */
/* public state / serialisation                                      */
/* ---------------------------------------------------------------- */

test('public state carries everything the UI needs and no secrets', () => {
  let state = gameWith(['A', 'B'], 100);
  state = play(state, [7, 3]);
  const pub = toPublicState(state);

  assert.equal(pub.targetNumber, 100);
  assert.equal(pub.currentScore, 10);
  assert.equal(pub.remainingScore, 90);
  assert.equal(pub.currentPlayerId, state.players[0].playerId);
  assert.equal(pub.status, STATUS.ACTIVE);
  assert.deepEqual(pub.selectable.allowed, [1,2,3,4,5,6,7,8,9,10]);
  assert.equal(pub.moveHistory.length, 2);
  assert.equal(pub.progress, 0.1);
  assert.equal(pub.players[0].totalMoves, 1);
  assert.deepEqual(pub.players[0].numbersSelected, [7]);

  // Mutating the snapshot must not affect the source state.
  pub.players[0].name = 'HACKED';
  pub.moveHistory[0].newScore = 999;
  assert.equal(state.players[0].name, 'A');
  assert.equal(state.moveHistory[0].newScore, 7);
});

test('validateMove returns the derived outcome without mutating', () => {
  const state = gameWith(['A', 'B'], 10);
  const mover = state.players[0].playerId;
  const result = validateMove(state, { playerId: mover, number: 10 });
  assert.deepEqual(result, { ok: true, number: 10, newScore: 10, isWinning: true });
  assert.equal(state.currentScore, 0);
});

test('disconnected players cannot move in online games', () => {
  let state = createGame({ mode: 'online', idFactory, targetNumber: 100 });
  state = addPlayer(state, { name: 'A', isHost: true });
  state = addPlayer(state, { name: 'B' });
  state = startGame(state);
  state = { ...state, players: state.players.map((p, i) => (i === 0 ? { ...p, connected: false } : p)) };
  assert.equal(errorCode(() => applyMove(state, { playerId: state.players[0].playerId, number: 5 })), ERROR.PLAYER_DISCONNECTED);
});
