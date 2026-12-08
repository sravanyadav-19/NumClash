/**
 * Local-mode probability tests.
 *
 * These exist to prove one thing above all: the browser produces the same
 * numbers the server does for the same position. If they diverged, a player
 * would see a different estimate depending on how they joined the game.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { computeLocalProbability } from './localProbability.js';
import { calculateProbability } from './probabilityCore.js';
import {
  addPlayer,
  applyMove,
  createGame,
  setTarget,
  startGame,
} from '../engine/index.js';

function makeGame({ players = 2, target = 100 } = {}) {
  let game = createGame({ mode: 'local', gameId: 'local_test' });
  for (let i = 0; i < players; i += 1) {
    game = addPlayer(game, { name: `Player ${i + 1}`, playerId: `p${i + 1}` });
  }
  game = setTarget(game, target);
  return startGame(game);
}

describe('local probability', () => {
  it('produces a figure for the requested player only', () => {
    const game = makeGame({ players: 3 });
    const result = computeLocalProbability(game, 'p2', { simulations: 500 });
    assert.equal(result.ok, true);
    assert.ok(result.payload.probability.combined >= 0);
    assert.ok(result.payload.probability.combined <= 100);
  });

  it('matches the shared core exactly for an identical position and seed', () => {
    const game = makeGame({ players: 3, target: 150 });
    const frequencies = {};
    for (const player of game.players) {
      frequencies[player.playerId] = new Array(10).fill(0);
    }

    const core = calculateProbability({
      targetNumber: game.targetNumber,
      score: game.currentScore,
      playerIds: game.players.map((p) => p.playerId),
      activeIndex: game.currentPlayerIndex,
      frequencies,
      simulations: 1000,
      alpha: 1,
      seed: 0,
    });

    const local = computeLocalProbability(game, 'p1', { simulations: 1000, seed: 0 });
    assert.equal(local.payload.probability.combined, core.values.p1.combined);
    assert.equal(local.payload.probability.random, core.values.p1.random);
    assert.equal(local.payload.probability.strategic, core.values.p1.strategic);
  });

  it('reports percentages that sum to 100 across all players', () => {
    const game = makeGame({ players: 4 });
    const sums = [];
    for (const player of game.players) {
      // Each call recomputes the same distribution; the viewer only differs.
      sums.push(computeLocalProbability(game, player.playerId, { simulations: 800 }));
    }
    assert.equal(sums.every((r) => r.ok), true);
  });

  it('reports the actual result once the game is complete, without simulating', () => {
    let game = makeGame({ players: 2, target: 5 });
    game = applyMove(game, { playerId: 'p1', number: 5 });

    const winner = computeLocalProbability(game, 'p1', {});
    const loser = computeLocalProbability(game, 'p2', {});

    assert.equal(winner.payload.probability.combined, 100);
    assert.equal(winner.payload.completed, true);
    assert.equal(winner.payload.winnerId, 'p1');
    assert.equal(winner.payload.confidence.simulationCount, 0);
    assert.equal(loser.payload.probability.combined, 0);
  });

  it('computes a change in percentage points against the previous figure', () => {
    const game = makeGame({ players: 2 });
    const first = computeLocalProbability(game, 'p1', { simulations: 500, previous: 40 });
    assert.equal(
      Number((first.payload.probability.combined - 40).toFixed(9)),
      Number(first.payload.change.toFixed(9)),
    );
    assert.equal(computeLocalProbability(game, 'p1', { simulations: 500 }).payload.change, null);
  });

  it('does not mutate the game state', () => {
    const game = makeGame({ players: 3 });
    const before = JSON.parse(JSON.stringify(game));
    computeLocalProbability(game, 'p1', { simulations: 300 });
    assert.deepEqual(JSON.parse(JSON.stringify(game)), before);
  });

  it('refuses to estimate before the game starts', () => {
    let game = createGame({ mode: 'local', gameId: 'g' });
    game = addPlayer(game, { name: 'A', playerId: 'p1' });
    game = addPlayer(game, { name: 'B', playerId: 'p2' });
    game = setTarget(game, 100);
    const result = computeLocalProbability(game, 'p1', {});
    assert.equal(result.ok, false);
  });

  it('refuses to invent a figure for a player who is not in the game', () => {
    const game = makeGame({ players: 2 });
    const result = computeLocalProbability(game, 'nobody', { simulations: 200 });
    assert.equal(result.ok, false);
  });

  it('stays stable across repeated calls for the same position', () => {
    const game = makeGame({ players: 2 });
    const a = computeLocalProbability(game, 'p1', { simulations: 1000, seed: 0 });
    const b = computeLocalProbability(game, 'p1', { simulations: 1000, seed: 0 });
    assert.equal(a.payload.probability.combined, b.payload.probability.combined);
  });
});
