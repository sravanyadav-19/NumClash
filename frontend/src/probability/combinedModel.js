/**
 * Model 3 — Combined probability.
 *
 *   P_combined(i) = 0.5 * P_random(i) + 0.5 * P_strategic(i)
 *
 * Weights are fixed. They are not tuned by score, turn count or target size.
 * Values are combined as raw floats; rounding happens only in the UI.
 */

/** Fixed model weights. Changing these changes the product's meaning. */
export const MODEL_WEIGHTS = Object.freeze({ random: 0.5, strategic: 0.5 });

/**
 * Convert win counts to percentages.
 * @param {number[]} wins
 * @param {number} simulations
 * @returns {number[]} percentages in 0..100
 */
export function toPercentages(wins, simulations) {
  const total = simulations > 0 ? simulations : 1;
  return wins.map((w) => (w / total) * 100);
}

/**
 * Combine the two models for every player.
 *
 * @param {number[]} randomPercentages
 * @param {number[]} strategicPercentages
 * @param {string[]} playerIds
 * @returns {Record<string, {random:number, strategic:number, combined:number}>}
 */
export function combine(randomPercentages, strategicPercentages, playerIds) {
  const result = {};
  playerIds.forEach((playerId, index) => {
    const random = randomPercentages[index] ?? 0;
    const strategic = strategicPercentages[index] ?? 0;
    result[playerId] = {
      random,
      strategic,
      combined: MODEL_WEIGHTS.random * random + MODEL_WEIGHTS.strategic * strategic,
    };
  });
  return result;
}

/**
 * Re-normalise percentages so they sum to exactly 100.
 *
 * Simulation noise means the raw totals land within a fraction of a percent of
 * 100. This scales every value by 100/sum, which preserves the 50/50 blend
 * (it is a single linear factor applied to both model outputs) and guarantees
 * the display never shows a total of 99.8% or 100.2%.
 *
 * @param {Record<string, {random:number, strategic:number, combined:number}>} values
 * @returns {Record<string, {random:number, strategic:number, combined:number}>}
 */
export function normalizeTotals(values) {
  const ids = Object.keys(values);
  if (ids.length === 0) return values;

  const combinedSum = ids.reduce((acc, id) => acc + values[id].combined, 0);
  if (!Number.isFinite(combinedSum) || combinedSum <= 0) return values;

  const factor = 100 / combinedSum;
  const normalized = {};
  for (const id of ids) {
    normalized[id] = {
      random: values[id].random * factor,
      strategic: values[id].strategic * factor,
      combined: values[id].combined * factor,
    };
  }
  return normalized;
}
