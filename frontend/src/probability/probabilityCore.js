/**
 * Shared probability core.
 *
 * The single implementation of "given this game position, what are the
 * probabilities?". Used by:
 *   · ProbabilityEngine.compute()  — in-process, synchronous
 *   · probabilityWorker.js         — inside a worker thread
 *
 * Both paths run identical code on identical inputs with the same seed, so the
 * worker result and the direct result are numerically the same. That equality is
 * what makes the worker safe to introduce for performance only.
 *
 * Input is plain, structured-cloneable data — no engine objects, no closures —
 * so it can cross a thread boundary.
 */

import { MAX_SELECTION } from '../engine/constants.js';
import { classifyBehavioralData, restrictToLegal, smoothedDistribution, sampleFromWeights } from './behaviorModel.js';
import { combine, normalizeTotals, toPercentages } from './combinedModel.js';
import { createRng } from './rng.js';
import { legalMax, simulateMatch } from './randomSimulator.js';

/**
 * @typedef {object} CoreInput
 * @property {number} targetNumber
 * @property {number} score
 * @property {string[]} playerIds
 * @property {number} activeIndex
 * @property {Record<string, number[]>} frequencies  playerId → 10 counts
 * @property {number} simulations
 * @property {number} alpha
 * @property {string|number} seed
 */

/**
 * Run one simulation batch for one model.
 *
 * @param {CoreInput} input
 * @param {'random'|'strategic'} model
 * @returns {number[]} win counts per player, in playerIds order
 */
function simulateModel(input, model) {
  const { targetNumber, score, playerIds, activeIndex, simulations, alpha } = input;
  const rng = createRng(`${input.seed}:${model}`);
  const snapshot = { targetNumber, score, playerIds, activeIndex };

  const distributions = new Map();
  if (model === 'strategic') {
    for (const playerId of playerIds) {
      const table = input.frequencies[playerId] ?? new Array(MAX_SELECTION).fill(0);
      distributions.set(playerId, smoothedDistribution(table, alpha));
    }
  }

  // Legal-restricted weights depend only on (player, remaining), and within one
  // simulation several turns share the same remaining value.
  const weightCache = new Map();

  const pickMove = (index, remaining, maxLegal, rngRef) => {
    const playerId = playerIds[index];
    const key = `${playerId}:${maxLegal}`;
    let entry = weightCache.get(key);
    if (!entry) {
      entry = restrictToLegal(distributions.get(playerId), remaining);
      weightCache.set(key, entry);
    }
    return sampleFromWeights(entry.weights, entry.maxLegal, rngRef);
  };

  const uniform = (values, remaining, maxLegal, rngRef) =>
    1 + Math.floor(rngRef() * maxLegal);

  const strategy = model === 'random' ? uniform : pickMove;
  const wins = new Array(playerIds.length).fill(0);

  for (let i = 0; i < simulations; i += 1) {
    const { winnerIndex } = simulateMatch(snapshot, strategy, rng);
    if (winnerIndex >= 0) wins[winnerIndex] += 1;
  }
  return wins;
}

/**
 * Compute both models and the combined figure.
 *
 * @param {CoreInput} input
 * @returns {{ok:true, values:Record<string,{random:number,strategic:number,combined:number}>, simulationCount:number, totals:Record<string,number>} | {ok:false, reason:string}}
 */
export function calculateProbability(input) {
  const { targetNumber, playerIds, simulations } = input;

  if (!Array.isArray(playerIds) || playerIds.length === 0) {
    return { ok: false, reason: 'no players' };
  }
  if (!Number.isFinite(targetNumber) || targetNumber < 0) {
    return { ok: false, reason: 'invalid target' };
  }
  if (!Number.isFinite(input.score) || input.score < 0) {
    return { ok: false, reason: 'invalid score' };
  }
  if (legalMax(targetNumber - input.score) < 1) {
    return { ok: false, reason: 'no legal moves remain' };
  }

  const randomWins = simulateModel(input, 'random');
  const strategicWins = simulateModel(input, 'strategic');

  const combined = normalizeTotals(
    combine(
      toPercentages(randomWins, simulations),
      toPercentages(strategicWins, simulations),
      playerIds,
    ),
  );

  const totals = {};
  for (const playerId of playerIds) {
    totals[playerId] = (input.frequencies[playerId] ?? []).reduce((a, b) => a + b, 0);
  }

  return { ok: true, values: combined, simulationCount: simulations, totals };
}

export { classifyBehavioralData };
