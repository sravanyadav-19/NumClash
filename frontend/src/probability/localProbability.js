/**
 * Local-mode probability (in-browser).
 *
 * Local games run entirely on one device, so there is no privacy boundary to
 * enforce and no server to ask — but the numbers must be *the same numbers* the
 * online game would produce. They are: this module imports the exact same
 * `probabilityCore.js` that the server's worker thread runs, with the same seed
 * and the same 10,000 simulations per model.
 *
 * What this deliberately does NOT do: guess, interpolate, or hold stale state.
 * Every call is a pure function of the position it is given.
 */

import { calculateProbability, classifyBehavioralData } from './probabilityCore.js';
import {
  BEHAVIORAL_LABELS,
  collectFrequencies,
} from './behaviorModel.js';
import { STATUS } from '../engine/index.js';

export const LOCAL_SIMULATIONS = 10_000;

/** Smallest and largest legal move, re-exported for the UI. */
export { BEHAVIORAL_LABELS, classifyBehavioralData };

function confidenceFor(frequencies, playerId, simulationCount) {
  const observed = frequencies.totals.get(playerId) ?? 0;
  const behavioralData = classifyBehavioralData(observed);
  return {
    simulationCount,
    behavioralMoves: observed,
    behavioralData,
    behavioralLabel: BEHAVIORAL_LABELS[behavioralData],
  };
}

/**
 * Compute one player's probability locally.
 *
 * @param {object} game engine state (read-only)
 * @param {string} playerId the viewer
 * @param {object} [options]
 * @param {number|null} [options.previous] previous combined value, for the delta
 * @param {number} [options.simulations]
 * @param {string|number} [options.seed]
 * @returns {{ok:true, payload:object} | {ok:false, reason:string}}
 */
export function computeLocalProbability(game, playerId, options = {}) {
  if (!game || !playerId) return { ok: false, reason: 'no game' };

  const frequencies = collectFrequencies(game);
  const previous = options.previous ?? null;

  // A completed game is not re-simulated: report the actual result.
  if (game.status === STATUS.COMPLETED) {
    const won = game.winner?.playerId === playerId;
    return {
      ok: true,
      payload: {
        gameId: game.gameId,
        stateVersion: game.turnRevision,
        probability: { random: won ? 100 : 0, strategic: won ? 100 : 0, combined: won ? 100 : 0 },
        change: previous === null ? null : (won ? 100 : 0) - previous,
        confidence: confidenceFor(frequencies, playerId, 0),
        completed: true,
        winnerId: game.winner?.playerId ?? null,
        calculatedAt: Date.now(),
      },
    };
  }

  if (game.status !== STATUS.ACTIVE) return { ok: false, reason: 'game not active' };

  const frequencyRecord = {};
  for (const [id, table] of frequencies.counts) frequencyRecord[id] = table;

  const core = calculateProbability({
    targetNumber: game.targetNumber,
    score: game.currentScore,
    playerIds: game.players.map((p) => p.playerId),
    activeIndex: game.currentPlayerIndex,
    frequencies: frequencyRecord,
    simulations: options.simulations ?? LOCAL_SIMULATIONS,
    alpha: 1,
    seed: options.seed ?? 0,
  });

  if (!core.ok) return { ok: false, reason: core.reason };

  const value = core.values[playerId];
  if (!value) return { ok: false, reason: 'player not in game' };

  return {
    ok: true,
    payload: {
      gameId: game.gameId,
      stateVersion: game.turnRevision,
      probability: {
        random: value.random,
        strategic: value.strategic,
        combined: value.combined,
      },
      change: previous === null ? null : value.combined - previous,
      confidence: confidenceFor(frequencies, playerId, core.simulationCount),
      completed: false,
      winnerId: null,
      calculatedAt: Date.now(),
    },
  };
}
