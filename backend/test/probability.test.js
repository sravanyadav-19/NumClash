/**
 * Unit tests for the probability models.
 *
 * Run: node --test test/probability.test.js
 *
 * Every assertion here maps to a numbered requirement in the feature spec.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BEHAVIORAL_DATA,
  classifyBehavioralData,
  collectFrequencies,
  restrictToLegal,
  runStrategicSimulations,
  smoothedDistribution,
} from '../src/probability/behaviorModel.js';
import { combine, normalizeTotals, toPercentages } from '../src/probability/combinedModel.js';
import { ProbabilityEngine } from '../src/probability/probabilityEngine.js';
import { validatePlayerProbability, validateResult } from '../src/probability/probabilityValidator.js';
import {
  buildSnapshot,
  legalMax,
  runRandomSimulations,
  simulateMatch,
  uniformPick,
} from '../src/probability/randomSimulator.js';
import { createRng } from '../src/probability/rng.js';
import { calculateProbability } from '../src/probability/probabilityCore.js';
import {
  addPlayer,
  applyMove,
  createGame,
  setTarget,
  startGame,
  STATUS,
} from '../src/engine/index.js';

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

function makeGame({ players = 2, target = 100, names } = {}) {
  let game = createGame({ mode: 'online', gameId: 'game_test' });
  for (let i = 0; i < players; i += 1) {
    game = addPlayer(game, { name: names?.[i] ?? `Player ${i + 1}`, playerId: `p${i + 1}` });
  }
  game = setTarget(game, target);
  return startGame(game);
}

const totals = (values) => Object.values(values).reduce((acc, v) => acc + v.combined, 0);

/* ------------------------------------------------------------------ */
/* Random model                                                        */
/* ------------------------------------------------------------------ */

describe('random model', () => {
  it('only ever generates legal moves', () => {
    const rng = createRng('legality');
    for (const remaining of [1, 2, 3, 7, 10, 11, 99, 500]) {
      const maxLegal = legalMax(remaining);
      assert.ok(maxLegal >= 1 && maxLegal <= 10, `maxLegal ${maxLegal} for remaining ${remaining}`);
      for (let i = 0; i < 200; i += 1) {
        const move = uniformPick(0, remaining, maxLegal, rng);
        assert.ok(move >= 1 && move <= maxLegal, `move ${move} outside 1..${maxLegal}`);
        assert.ok(move <= remaining, `move ${move} exceeds remaining ${remaining}`);
      }
    }
  });

  it('legalMax matches the engine rules for every distance 1..25', () => {
    for (let remaining = 1; remaining <= 25; remaining += 1) {
      const expected = Math.min(10, remaining);
      assert.equal(legalMax(remaining), expected, `remaining ${remaining}`);
    }
  });

  it('every simulation terminates and lands exactly on the target', () => {
    const rng = createRng('termination');
    const snapshot = buildSnapshot(makeGame({ players: 3, target: 100 }));
    for (let i = 0; i < 500; i += 1) {
      const { winnerIndex, moves } = simulateMatch(snapshot, uniformPick, rng);
      assert.ok(winnerIndex >= 0 && winnerIndex < 3);
      assert.ok(moves > 0 && moves <= 100);
    }
  });

  it('works for custom targets including very large ones', () => {
    for (const target of [1, 2, 7, 37, 101, 1000, 12345]) {
      const snapshot = buildSnapshot(makeGame({ players: 2, target }));
      const rng = createRng(`t${target}`);
      const { winnerIndex } = simulateMatch(snapshot, uniformPick, rng);
      assert.ok(winnerIndex >= 0, `target ${target} did not produce a winner`);
    }
  });

  it('produces percentages between 0 and 100 that sum to ~100', () => {
    const snapshot = buildSnapshot(makeGame({ players: 4, target: 100 }));
    const run = runRandomSimulations(snapshot, { simulations: 2000, seed: 7 });
    const pct = toPercentages(run.wins, run.simulations);
    assert.equal(pct.length, 4);
    pct.forEach((p) => assert.ok(p >= 0 && p <= 100));
    const sum = pct.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 100) < 0.0001, `sum ${sum}`);
  });

  it('works for 2 to 5 players', () => {
    for (let players = 2; players <= 5; players += 1) {
      const snapshot = buildSnapshot(makeGame({ players, target: 100 }));
      const run = runRandomSimulations(snapshot, { simulations: 2000, seed: players });
      const pct = toPercentages(run.wins, run.simulations);
      assert.equal(pct.length, players);
      assert.ok(Math.abs(pct.reduce((a, b) => a + b, 0) - 100) < 0.0001);
    }
  });

  it('does not mutate the real game state', () => {
    const game = makeGame({ players: 3, target: 100 });
    const before = JSON.parse(JSON.stringify(game));
    const snapshot = buildSnapshot(game);
    runRandomSimulations(snapshot, { simulations: 500, seed: 1 });
    assert.deepEqual(JSON.parse(JSON.stringify(game)), before);
  });

  it('is reproducible for a fixed seed', () => {
    const snapshot = buildSnapshot(makeGame({ players: 3, target: 100 }));
    const a = runRandomSimulations(snapshot, { simulations: 1000, seed: 'same' });
    const b = runRandomSimulations(snapshot, { simulations: 1000, seed: 'same' });
    const c = runRandomSimulations(snapshot, { simulations: 1000, seed: 'different' });
    assert.deepEqual(a.wins, b.wins);
    assert.notDeepEqual(a.wins, c.wins);
  });

  it('gives the completed-game winner 100% and everyone else 0%', () => {
    // 2 players, target 5: p1 adds 5 on the first move and wins.
    let game = makeGame({ players: 2, target: 5 });
    game = applyMove(game, { playerId: 'p1', number: 5 });
    assert.equal(game.status, STATUS.COMPLETED);

    const engine = new ProbabilityEngine({ simulations: 100 });
    const result = engine.compute(game);
    assert.equal(result.ok, true);
    assert.equal(result.completed, true);
    assert.equal(result.values.p1.combined, 100);
    assert.equal(result.values.p2.combined, 0);
    assert.equal(result.confidenceFor('p1').simulationCount, 0, 'completed games are not re-simulated');
  });
});

/* ------------------------------------------------------------------ */
/* Strategic model                                                     */
/* ------------------------------------------------------------------ */

describe('strategic model', () => {
  it('falls back to the smoothed uniform prior with zero observations', () => {
    const distribution = smoothedDistribution(new Array(10).fill(0), 1);
    assert.equal(distribution.length, 10);
    distribution.forEach((p) => assert.ok(Math.abs(p - 0.1) < 1e-12, `p=${p}`));
    assert.ok(Math.abs(distribution.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  });

  it('applies Laplace smoothing to exactly one observation', () => {
    const table = new Array(10).fill(0);
    table[4] = 1; // one move of "5"
    const distribution = smoothedDistribution(table, 1);
    // (1+1)/(1+10) for the observed number, (0+1)/(1+10) for the rest
    assert.ok(Math.abs(distribution[4] - 2 / 11) < 1e-12);
    assert.ok(Math.abs(distribution[0] - 1 / 11) < 1e-12);
    assert.ok(Math.abs(distribution.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  });

  it('gives illegal moves zero weight and renormalises the rest', () => {
    const distribution = new Array(10).fill(0.1);
    const { weights, maxLegal } = restrictToLegal(distribution, 3);
    assert.equal(maxLegal, 3);
    assert.equal(weights[3], 0, 'move 4 must be zero when only 3 remain');
    assert.equal(weights[9], 0);
    const sum = weights.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1) < 1e-12, `sum ${sum}`);
    assert.ok(Math.abs(weights[0] - 1 / 3) < 1e-12);
  });

  it('falls back to a uniform legal prior when no history matches a legal move', () => {
    const table = new Array(10).fill(0);
    table[9] = 5; // player only ever chose 10
    const distribution = smoothedDistribution(table, 1);
    const { weights } = restrictToLegal(distribution, 2);
    // Smoothed weights still give 1/2 to each legal slot after renormalising.
    assert.ok(Math.abs(weights[0] - 0.5) < 1e-12);
    assert.ok(Math.abs(weights[1] - 0.5) < 1e-12);
    assert.equal(weights[2], 0);
    assert.ok(Math.abs(weights.reduce((a, b) => a + b, 0) - 1) < 1e-12);
  });

  it('records only accepted moves', () => {
    let game = makeGame({ players: 2, target: 100 });
    game = applyMove(game, { playerId: 'p1', number: 4 });
    // p2 tries an illegal move: too large for the remaining score later, and
    // an out-of-turn move here. Both must throw without recording anything.
    assert.throws(() => applyMove(game, { playerId: 'p1', number: 5 }), /It is not your turn/);
    assert.throws(() => applyMove(game, { playerId: 'p2', number: 99 }), /between 1 and 10/);

    const frequencies = collectFrequencies(game);
    assert.deepEqual(frequencies.counts.get('p1').slice(0, 5), [0, 0, 0, 1, 0]);
    assert.equal(frequencies.totals.get('p1'), 1);
    assert.equal(frequencies.totals.get('p2'), 0);
    assert.equal(frequencies.totalMoves, 1);
  });

  it('classifies behavioural data at the specified thresholds', () => {
    assert.equal(classifyBehavioralData(0), BEHAVIORAL_DATA.VERY_LIMITED);
    assert.equal(classifyBehavioralData(2), BEHAVIORAL_DATA.VERY_LIMITED);
    assert.equal(classifyBehavioralData(3), BEHAVIORAL_DATA.LIMITED);
    assert.equal(classifyBehavioralData(5), BEHAVIORAL_DATA.LIMITED);
    assert.equal(classifyBehavioralData(6), BEHAVIORAL_DATA.DEVELOPING);
    assert.equal(classifyBehavioralData(14), BEHAVIORAL_DATA.DEVELOPING);
    assert.equal(classifyBehavioralData(15), BEHAVIORAL_DATA.RICH);
    assert.equal(classifyBehavioralData(500), BEHAVIORAL_DATA.RICH);
  });

  it('produces valid distributions and normalised results for 2..5 players', () => {
    for (let players = 2; players <= 5; players += 1) {
      const game = makeGame({ players, target: 100 });
      const snapshot = buildSnapshot(game);
      const frequencies = collectFrequencies(game);
      const run = runStrategicSimulations(snapshot, frequencies, {
        simulations: 2000,
        seed: `s${players}`,
      });
      Object.values(run.distributions).forEach((distribution) => {
        const sum = distribution.reduce((a, b) => a + b, 0);
        assert.ok(Math.abs(sum - 1) < 1e-9);
      });
      const pct = toPercentages(run.wins, run.simulations);
      assert.ok(Math.abs(pct.reduce((a, b) => a + b, 0) - 100) < 1e-9);
    }
  });

  it('does not mutate the real state', () => {
    let game = makeGame({ players: 3, target: 100 });
    game = applyMove(game, { playerId: 'p1', number: 1 });
    const before = JSON.parse(JSON.stringify(game));
    runStrategicSimulations(buildSnapshot(game), collectFrequencies(game), {
      simulations: 500,
      seed: 3,
    });
    assert.deepEqual(JSON.parse(JSON.stringify(game)), before);
  });
});

/* ------------------------------------------------------------------ */
/* Combined model                                                      */
/* ------------------------------------------------------------------ */

describe('combined model', () => {
  it('weights the two models exactly 50/50', () => {
    const values = combine([40, 60], [20, 80], ['a', 'b']);
    assert.equal(values.a.combined, 0.5 * 40 + 0.5 * 20);
    assert.equal(values.b.combined, 0.5 * 60 + 0.5 * 80);
  });

  it('does not round before combining', () => {
    const values = combine([33.333333, 66.666667], [33.333333, 66.666667], ['a', 'b']);
    assert.equal(values.a.combined, 0.5 * 33.333333 + 0.5 * 33.333333);
    assert.ok(Math.abs(values.a.combined - 33.333333) < 1e-12);
  });

  it('normalises totals to exactly 100 without changing the ranking', () => {
    const raw = {
      a: { random: 50.2, strategic: 50.2, combined: 50.2 },
      b: { random: 49.6, strategic: 49.6, combined: 49.6 },
    };
    const normalized = normalizeTotals(raw);
    assert.ok(Math.abs(totals(normalized) - 100) < 1e-9);
    assert.ok(normalized.a.combined > normalized.b.combined);
  });

  it('preserves the 50/50 blend after normalisation', () => {
    const raw = {
      a: { random: 60, strategic: 20, combined: 40 },
      b: { random: 40, strategic: 80, combined: 60 },
    };
    const normalized = normalizeTotals(raw);
    for (const key of ['a', 'b']) {
      const expected = 0.5 * normalized[key].random + 0.5 * normalized[key].strategic;
      assert.ok(Math.abs(expected - normalized[key].combined) < 1e-9);
    }
  });
});

/* ------------------------------------------------------------------ */
/* Validation + engine orchestration                                   */
/* ------------------------------------------------------------------ */

describe('output validation', () => {
  it('rejects non-finite, out-of-range and mis-weighted values', () => {
    assert.equal(validatePlayerProbability({ random: NaN, strategic: 10, combined: 10 }).ok, false);
    assert.equal(validatePlayerProbability({ random: 120, strategic: 10, combined: 65 }).ok, false);
    assert.equal(validatePlayerProbability({ random: 10, strategic: 10, combined: 90 }).ok, false);
    assert.equal(validatePlayerProbability({ random: 10, strategic: 10, combined: 10 }).ok, true);
  });

  it('rejects a result whose total is far from 100', () => {
    const bad = {
      a: { random: 10, strategic: 10, combined: 10 },
      b: { random: 10, strategic: 10, combined: 10 },
    };
    assert.equal(validateResult(bad, { expectedPlayerIds: ['a', 'b'] }).ok, false);
  });

  it('accepts a well-formed result', () => {
    const good = {
      a: { random: 40, strategic: 40, combined: 40 },
      b: { random: 60, strategic: 60, combined: 60 },
    };
    assert.equal(validateResult(good, { expectedPlayerIds: ['a', 'b'] }).ok, true);
  });
});

describe('probability engine', () => {
  it('computes a full, normalised result for every player', () => {
    const engine = new ProbabilityEngine({ simulations: 2000 });
    const result = engine.compute(makeGame({ players: 4, target: 100 }));
    assert.equal(result.ok, true);
    assert.equal(Object.keys(result.values).length, 4);
    assert.ok(Math.abs(totals(result.values) - 100) < 0.5);
    Object.values(result.values).forEach((v) => {
      assert.ok(v.combined >= 0 && v.combined <= 100);
      assert.ok(Math.abs(0.5 * v.random + 0.5 * v.strategic - v.combined) < 0.01);
    });
  });

  it('delivers one payload per player, each containing only that player’s values', async () => {
    const engine = new ProbabilityEngine({ simulations: 500, workerCount: false });
    const game = makeGame({ players: 3, target: 100 });
    const seen = new Map();

    await engine.onAcceptedMove({
      roomCode: 'ROOM01',
      game,
      stateVersion: 1,
      deliver: (playerId, payload) => seen.set(playerId, payload),
    });

    assert.deepEqual([...seen.keys()].sort(), ['p1', 'p2', 'p3']);
    for (const [playerId, payload] of seen) {
      // The payload must not leak another player's id or figures.
      const others = ['p1', 'p2', 'p3'].filter((id) => id !== playerId);
      for (const other of others) {
        assert.equal(JSON.stringify(payload).includes(other), false, `payload for ${playerId} mentions ${other}`);
      }
      assert.equal(payload.stateVersion, 1);
      assert.equal(payload.probability.random >= 0, true);
    }
  });

  it('tags every result with the state version it came from', async () => {
    const engine = new ProbabilityEngine({ simulations: 200, workerCount: false });
    const game = makeGame({ players: 2, target: 100 });
    const versions = [];
    for (const version of [1, 2, 3]) {
      await engine.onAcceptedMove({
        roomCode: 'ROOM02',
        game: { ...game, turnRevision: version },
        stateVersion: version,
        deliver: (_id, payload) => versions.push(payload.stateVersion),
      });
    }
    assert.deepEqual(versions, [1, 1, 2, 2, 3, 3]);
    assert.equal(engine.lastResultFor('ROOM02', 'p1').stateVersion, 3);
  });

  it('skips recomputation for identical inputs (dedupe)', async () => {
    const engine = new ProbabilityEngine({ simulations: 200, workerCount: false });
    const game = makeGame({ players: 2, target: 100 });
    const first = await engine.onAcceptedMove({ roomCode: 'ROOM03', game, stateVersion: 1, deliver: () => {} });
    const second = await engine.onAcceptedMove({ roomCode: 'ROOM03', game, stateVersion: 1, deliver: () => {} });
    assert.equal(first.delivered, 2);
    assert.equal(second.cached, true);
    assert.equal(engine.snapshotStats().cacheHits, 1);
  });

  it('never returns another player’s stored result', async () => {
    const engine = new ProbabilityEngine({ simulations: 200, workerCount: false });
    const game = makeGame({ players: 2, target: 100 });
    await engine.onAcceptedMove({ roomCode: 'ROOM04', game, stateVersion: 1, deliver: () => {} });
    assert.equal(engine.lastResultFor('ROOM04', 'nobody'), null);
    assert.equal(engine.lastResultFor('UNKNOWN', 'p1'), null);
    assert.equal(engine.lastResultFor('ROOM04', 'p2').probability.combined >= 0, true);
  });

  it('clears stored figures when a round restarts', async () => {
    const engine = new ProbabilityEngine({ simulations: 200, workerCount: false });
    const game = makeGame({ players: 2, target: 100 });
    await engine.onAcceptedMove({ roomCode: 'ROOM05', game, stateVersion: 1, deliver: () => {} });
    assert.notEqual(engine.lastResultFor('ROOM05', 'p1'), null);
    engine.resetRoom('ROOM05');
    assert.equal(engine.lastResultFor('ROOM05', 'p1'), null);
  });

  it('computes a change value against the previous figure', async () => {
    const engine = new ProbabilityEngine({ simulations: 3000, workerCount: false });
    let game = makeGame({ players: 2, target: 100 });
    // A fresh game is at turnRevision 0; the first move takes it to 1.
    await engine.onAcceptedMove({ roomCode: 'ROOM06', game, stateVersion: 0, deliver: () => {} });
    const first = engine.lastResultFor('ROOM06', 'p1');

    game = applyMove(game, { playerId: 'p1', number: 1 });
    await engine.onAcceptedMove({ roomCode: 'ROOM06', game, stateVersion: game.turnRevision, deliver: () => {} });
    const second = engine.lastResultFor('ROOM06', 'p1');

    assert.equal(first.change, null, 'first calculation has nothing to compare against');
    assert.equal(
      Number((second.probability.combined - first.probability.combined).toFixed(9)),
      Number(second.change.toFixed(9)),
    );
  });

  it('reports a failure instead of inventing numbers when state is unusable', () => {
    const engine = new ProbabilityEngine({ simulations: 100 });
    const empty = createGame({ mode: 'online' });
    const result = engine.compute(empty);
    assert.equal(result.ok, false);
  });

  it('stops predicting once the game is complete', () => {
    const engine = new ProbabilityEngine({ simulations: 100 });
    let game = makeGame({ players: 2, target: 5 });
    game = applyMove(game, { playerId: 'p1', number: 5 });
    const result = engine.compute(game);
    assert.equal(result.completed, true);
    assert.equal(Object.values(result.values).every((v) => v.combined === 100 || v.combined === 0), true);
  });

describe('failure handling', () => {
  it('keeps the last valid estimate and reports unavailable when a calculation throws', async () => {
    let shouldFail = false;
    const engine = new ProbabilityEngine({
      simulations: 500,
      workerCount: false,
      calculate: (input) => {
        if (shouldFail) throw new Error('forced failure');
        return calculateProbabilityForTest(input);
      },
    });

    const game = makeGame({ players: 2, target: 100 });

    // 1. A successful calculation sets a baseline.
    await engine.onAcceptedMove({
      roomCode: 'FAIL01',
      game,
      stateVersion: 1,
      deliver: () => {},
    });
    const baseline = engine.lastResultFor('FAIL01', 'p1');
    assert.ok(baseline, 'baseline figure exists');

    // 2. The next cancellation must not fabricate or destroy a value.
    shouldFail = true;
    const unavailable = [];
    const result = await engine.onAcceptedMove({
      roomCode: 'FAIL01',
      game: applyMove(game, { playerId: 'p1', number: 1 }),
      stateVersion: 2,
      deliver: () => {
        throw new Error('deliver must not be called on failure');
      },
      deliverUnavailable: (playerId, reason) => unavailable.push([playerId, reason]),
    });

    assert.equal(result.delivered, 0);
    assert.equal(unavailable.length, 2, 'both players are told, and only them');
    assert.deepEqual(unavailable.map(([id]) => id).sort(), ['p1', 'p2']);

    // 3. The last valid figure survived, unchanged and still version-tagged.
    const after = engine.lastResultFor('FAIL01', 'p1');
    assert.equal(after.probability.combined, baseline.probability.combined);
    assert.equal(after.stateVersion, 1);
    assert.equal(engine.snapshotStats().failures >= 1, true);
  });

  it('reports a failure when the state has no legal moves left', async () => {
    const engine = new ProbabilityEngine({ simulations: 100, workerCount: false });
    const game = { ...makeGame({ players: 2, target: 100 }), currentScore: 100, status: 'active' };
    const result = engine.compute(game);
    assert.equal(result.ok, false);
    assert.match(result.reason, /no legal moves/);
  });
});

/** Reference implementation for the injected seam. */
function calculateProbabilityForTest(input) {
  return calculateProbability(input);
}
});
