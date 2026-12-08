/**
 * Model 1 — Random legal-move simulation.
 *
 * Assumes every player picks uniformly at random from the moves that are legal
 * in the simulated state. "Legal" is not re-invented here: the engine's own
 * `selectableRange` decides, so a rule change in the engine propagates to the
 * simulation automatically (see `legalMax`).
 *
 * The simulator never touches a live game object. It reads a small frozen
 * "snapshot" of the numbers it needs (score, target, player order, active
 * index) and works on local variables. That keeps it safe to run in a worker
 * thread and impossible to mutate real state by accident.
 */

import { MAX_SELECTION, MIN_SELECTION } from '../engine/constants.js';
import { selectableRange } from '../engine/validate.js';
import { createRng, randomInt } from './rng.js';

/** Hard stop for the target loop. A legal move is >= 1, so a game can never
 *  need more than `targetNumber` moves; this is a defensive assertion, not a
 *  business rule. */
const MAX_MOVES_PER_SIM = 2_000_000;

/**
 * The highest legal move from a given remaining distance.
 *
 * Delegates to the engine so the simulation can never disagree with the rules
 * that are actually enforced. Returns 0 when no move is legal (game already at
 * or past the target), which callers treat as "should not happen".
 *
 * @param {number} remaining points left to the target
 * @returns {number} 0..MAX_SELECTION
 */
export function legalMax(remaining) {
  if (remaining <= 0) return 0;
  const { allowed } = selectableRange({ targetNumber: remaining, currentScore: 0 });
  return allowed.length > 0 ? allowed[allowed.length - 1] : 0;
}

/**
 * Build the minimal immutable view a simulation needs.
 *
 * @param {object} game engine state (read-only)
 * @param {object} [options]
 * @param {number} [options.score] override the starting score
 * @returns {{targetNumber:number, score:number, playerIds:string[], activeIndex:number}}
 */
export function buildSnapshot(game, options = {}) {
  const score = options.score ?? game.currentScore;
  const count = game.players.length;
  const activeIndex =
    Number.isInteger(game.currentPlayerIndex) && count > 0
      ? ((game.currentPlayerIndex % count) + count) % count
      : 0;

  return Object.freeze({
    targetNumber: game.targetNumber,
    score,
    playerIds: Object.freeze(game.players.map((p) => p.playerId)),
    activeIndex,
  });
}

/**
 * Play one simulated match to completion.
 *
 * @param {{targetNumber:number, score:number, playerIds:string[], activeIndex:number}} snapshot
 * @param {(index:number, remaining:number, maxLegal:number, rng:()=>number) => number} pickMove
 *        strategy used for the move; must return a number in 1..maxLegal
 * @param {() => number} rng
 * @returns {{winnerIndex:number, moves:number}}
 */
export function simulateMatch(snapshot, pickMove, rng) {
  const { targetNumber, playerIds } = snapshot;
  const count = playerIds.length;
  let score = snapshot.score;
  let index = snapshot.activeIndex;
  let moves = 0;

  while (score < targetNumber) {
    const remaining = targetNumber - score;
    const maxLegal = legalMax(remaining);
    if (maxLegal < MIN_SELECTION) break; // unreachable with valid rules; terminates regardless

    const selected = pickMove(index, remaining, maxLegal, rng);
    // Guard: a strategy returning an illegal move would corrupt the result.
    // Clamping keeps the simulation legal and terminating even if a future
    // strategy is buggy.
    const move = Math.min(Math.max(selected, MIN_SELECTION), Math.min(maxLegal, MAX_SELECTION));

    score += move;
    moves += 1;
    if (moves > MAX_MOVES_PER_SIM) break; // defensive: never spin forever

    if (score === targetNumber) return { winnerIndex: index, moves };
    index = (index + 1) % count;
  }

  return { winnerIndex: -1, moves };
}

/** Uniform legal move — the random model's strategy. */
export function uniformPick(_index, _remaining, maxLegal, rng) {
  return randomInt(rng, maxLegal);
}

/**
 * Run N random simulations and return per-player win counts.
 *
 * @param {object} snapshot from buildSnapshot
 * @param {object} [options]
 * @param {number} [options.simulations=10000]
 * @param {string|number} [options.seed=0]
 * @returns {{simulations:number, wins:number[], winsByPlayer:Record<string,number>, unfinished:number, seed:string|number}}
 */
export function runRandomSimulations(snapshot, options = {}) {
  const simulations = Math.max(1, Math.floor(options.simulations ?? 10_000));
  const seed = options.seed ?? 0;
  const rng = createRng(seed);

  const wins = new Array(snapshot.playerIds.length).fill(0);
  let unfinished = 0;

  for (let i = 0; i < simulations; i += 1) {
    const { winnerIndex } = simulateMatch(snapshot, uniformPick, rng);
    if (winnerIndex >= 0) wins[winnerIndex] += 1;
    else unfinished += 1;
  }

  const winsByPlayer = {};
  snapshot.playerIds.forEach((id, index) => {
    winsByPlayer[id] = wins[index];
  });

  return { simulations, wins, winsByPlayer, unfinished, seed };
}
