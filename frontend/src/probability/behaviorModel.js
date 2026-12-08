/**
 * Model 2 — Strategic behaviour model.
 *
 * Records how often each player chose each number (only moves the server
 * accepted), smooths that into a probability distribution, and — during
 * simulation — conditions it on the moves that are legal right now.
 *
 * This is a frequency model. It estimates *observed tendencies*, nothing more.
 * It knows nothing about intent, and the label it reports describes how much
 * data exists, not how predictable a player is.
 *
 * Extensibility: `distributionFor` takes a context object already. Today the
 * context only needs `remaining`, but the signature leaves room for game stage,
 * turn position and remaining-distance buckets without changing callers.
 */

import { MAX_SELECTION, MIN_SELECTION } from '../engine/constants.js';
import { selectableRange } from '../engine/validate.js';
import { createRng } from './rng.js';
import { simulateMatch } from './randomSimulator.js';

/** Laplace / Dirichlet smoothing strength. */
export const DEFAULT_ALPHA = 1;

/** How much behavioural evidence exists. Describes quantity only. */
export const BEHAVIORAL_DATA = Object.freeze({
  VERY_LIMITED: 'very_limited',
  LIMITED: 'limited',
  DEVELOPING: 'developing',
  RICH: 'rich',
});

export const BEHAVIORAL_LABELS = Object.freeze({
  [BEHAVIORAL_DATA.VERY_LIMITED]: 'Very limited data',
  [BEHAVIORAL_DATA.LIMITED]: 'Limited data',
  [BEHAVIORAL_DATA.DEVELOPING]: 'Developing pattern',
  [BEHAVIORAL_DATA.RICH]: 'More behavioral data',
});

/**
 * Classification thresholds, exactly as specified:
 *   0–2 very limited · 3–5 limited · 6–14 developing · 15+ more data
 *
 * @param {number} observedMoves
 * @returns {keyof BEHAVIORAL_DATA}
 */
export function classifyBehavioralData(observedMoves) {
  const n = Number.isFinite(observedMoves) ? observedMoves : 0;
  if (n <= 2) return BEHAVIORAL_DATA.VERY_LIMITED;
  if (n <= 5) return BEHAVIORAL_DATA.LIMITED;
  if (n <= 14) return BEHAVIORAL_DATA.DEVELOPING;
  return BEHAVIORAL_DATA.RICH;
}

/** Index into a 10-slot table for a move of `number`. */
const slot = (number) => number - MIN_SELECTION;

/**
 * Build per-player frequency tables from accepted moves.
 *
 * Only accepted moves exist in `moveHistory` / `numbersSelected`: the engine
 * appends them inside `applyMove` after `validateMove` succeeds, so a rejected
 * move can never appear here. Duplicate frames are rejected by `turnRevision`
 * before `applyMove`, so one move is recorded once.
 *
 * @param {object} game engine state (read-only)
 * @param {object} [options]
 * @param {Record<string, number[]>} [options.overrides] per-player number lists
 *        (used by tests and by local mode, which has no server history)
 * @returns {{counts: Map<string, number[]>, totals: Map<string, number>, totalMoves:number}}
 */
export function collectFrequencies(game, options = {}) {
  const counts = new Map();
  const totals = new Map();
  let totalMoves = 0;

  game.players.forEach((player) => {
    const numbers = options.overrides?.[player.playerId] ?? player.numbersSelected ?? [];
    const table = new Array(MAX_SELECTION).fill(0);
    for (const raw of numbers) {
      const number = Number(raw);
      if (!Number.isInteger(number) || number < MIN_SELECTION || number > MAX_SELECTION) continue;
      table[slot(number)] += 1;
      totalMoves += 1;
    }
    counts.set(player.playerId, table);
    totals.set(player.playerId, table.reduce((a, b) => a + b, 0));
  });

  return { counts, totals, totalMoves };
}

/**
 * Smoothed probability distribution over all ten numbers.
 *
 *   P(X = j) = (c_j + alpha) / (n + 10 * alpha)
 *
 * With n = 0 this is uniform 10%, which is exactly the smoothed prior: no
 * history must never mean "certain" about anything.
 *
 * @param {number[]} table length-10 counts
 * @param {number} [alpha]
 * @returns {number[]} length-10 probabilities summing to 1
 */
export function smoothedDistribution(table, alpha = DEFAULT_ALPHA) {
  const safeAlpha = Number.isFinite(alpha) && alpha > 0 ? alpha : DEFAULT_ALPHA;
  const n = table.reduce((a, b) => a + b, 0);
  const denominator = n + MAX_SELECTION * safeAlpha;
  const distribution = table.map((c) => (c + safeAlpha) / denominator);

  // Absorb float drift so the array always sums to exactly 1 for callers that
  // multiply by 100 and compare totals.
  const sum = distribution.reduce((a, b) => a + b, 0);
  const last = distribution.length - 1;
  distribution[last] += 1 - sum;
  return distribution;
}

/**
 * Restrict a distribution to the moves that are legal in the simulated state
 * and renormalise.
 *
 * Illegal moves get weight exactly 0. If every weighted move is illegal (for
 * example a player always chose 10 but only 3 points remain), the result falls
 * back to a uniform distribution over the legal moves — never to a zero-sum
 * array, which would make the simulation unable to choose.
 *
 * @param {number[]} distribution length-10 probabilities
 * @param {number} remaining points left to the target
 * @returns {{weights:number[], maxLegal:number}}
 */
export function restrictToLegal(distribution, remaining) {
  const { allowed } = selectableRange({ targetNumber: remaining, currentScore: 0 });
  const maxLegal = allowed.length > 0 ? allowed[allowed.length - 1] : 0;

  const weights = new Array(MAX_SELECTION).fill(0);
  let total = 0;
  for (let number = MIN_SELECTION; number <= maxLegal; number += 1) {
    const weight = distribution[slot(number)] ?? 0;
    weights[slot(number)] = weight;
    total += weight;
  }

  if (total > 0) {
    for (let i = 0; i < weights.length; i += 1) {
      if (weights[i] > 0) weights[i] /= total;
    }
    return { weights, maxLegal };
  }

  // No history matched a legal move: use the prior over legal moves only.
  const uniform = 1 / Math.max(1, maxLegal);
  for (let number = MIN_SELECTION; number <= maxLegal; number += 1) {
    weights[slot(number)] = uniform;
  }
  return { weights, maxLegal };
}

/** Sample one move from a renormalised weight array. */
export function sampleFromWeights(weights, maxLegal, rng) {
  let roll = rng();
  for (let number = MIN_SELECTION; number <= maxLegal; number += 1) {
    const weight = weights[slot(number)];
    if (weight <= 0) continue;
    if (roll < weight) return number;
    roll -= weight;
  }
  // Float drift: return the highest legal number that carries weight.
  for (let number = maxLegal; number >= MIN_SELECTION; number -= 1) {
    if (weights[slot(number)] > 0) return number;
  }
  return maxLegal || MIN_SELECTION;
}

/**
 * Run N simulations in which each player follows their own smoothed, legal-
 * restricted distribution.
 *
 * @param {object} snapshot from randomSimulator.buildSnapshot
 * @param {object} frequencies from collectFrequencies
 * @param {object} [options]
 * @param {number} [options.simulations=10000]
 * @param {number} [options.alpha=1]
 * @param {string|number} [options.seed=0]
 * @returns {{simulations:number, wins:number[], winsByPlayer:Record<string,number>, unfinished:number, distributions:Record<string,number[]>}}
 */
export function runStrategicSimulations(snapshot, frequencies, options = {}) {
  const simulations = Math.max(1, Math.floor(options.simulations ?? 10_000));
  const alpha = options.alpha ?? DEFAULT_ALPHA;
  const seed = options.seed ?? 0;
  const rng = createRng(seed);

  // Precompute each player's full smoothed distribution once per run.
  const distributions = new Map();
  const distributionsByPlayer = {};
  for (const playerId of snapshot.playerIds) {
    const table = frequencies.counts.get(playerId) ?? new Array(MAX_SELECTION).fill(0);
    const distribution = smoothedDistribution(table, alpha);
    distributions.set(playerId, distribution);
    distributionsByPlayer[playerId] = distribution;
  }

  // Per-run cache: legal-restricted weights change with `remaining`, and many
  // players in a sim share the same remaining value, so this saves real work.
  const weightCache = new Map();

  const pickMove = (index, remaining, maxLegal, rngRef) => {
    const playerId = snapshot.playerIds[index];
    const cacheKey = `${playerId}:${maxLegal}`;
    let entry = weightCache.get(cacheKey);
    if (!entry) {
      entry = restrictToLegal(distributions.get(playerId), remaining);
      weightCache.set(cacheKey, entry);
    }
    return sampleFromWeights(entry.weights, entry.maxLegal, rngRef);
  };

  const wins = new Array(snapshot.playerIds.length).fill(0);
  let unfinished = 0;

  for (let i = 0; i < simulations; i += 1) {
    const { winnerIndex } = simulateMatch(snapshot, pickMove, rng);
    if (winnerIndex >= 0) wins[winnerIndex] += 1;
    else unfinished += 1;
  }

  const winsByPlayer = {};
  snapshot.playerIds.forEach((id, index) => {
    winsByPlayer[id] = wins[index];
  });

  return { simulations, wins, winsByPlayer, unfinished, distributions: distributionsByPlayer };
}
