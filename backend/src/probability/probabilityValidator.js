/**
 * Output validation for the probability engine.
 *
 * Nothing reaches a player unless it passes this. A failed validation is
 * treated as a calculation failure, never as "close enough" — the client keeps
 * its last valid figure and is told the update failed.
 */

/** Totals must land inside this band of 100%. */
export const TOTAL_TOLERANCE = 1.0;

const isFiniteNumber = (v) => typeof v === 'number' && Number.isFinite(v);

/**
 * Validate one player's model triple.
 *
 * @param {{random:number, strategic:number, combined:number}} value
 * @param {number} [tolerance] allowed deviation of combined from the 50/50 blend
 * @returns {{ok:boolean, reason?:string}}
 */
export function validatePlayerProbability(value, tolerance = 0.05) {
  if (!value || typeof value !== 'object') return { ok: false, reason: 'missing value' };
  for (const key of ['random', 'strategic', 'combined']) {
    if (!isFiniteNumber(value[key])) return { ok: false, reason: `${key} is not finite` };
    if (value[key] < 0 || value[key] > 100) return { ok: false, reason: `${key} outside 0..100` };
  }
  const expected = 0.5 * value.random + 0.5 * value.strategic;
  if (Math.abs(expected - value.combined) > tolerance) {
    return { ok: false, reason: 'combined is not the 50/50 blend of the two models' };
  }
  return { ok: true };
}

/**
 * Validate a full result set.
 *
 * @param {Record<string, {random:number, strategic:number, combined:number}>} values
 * @param {{expectedPlayerIds?: string[], tolerance?: number}} [options]
 * @returns {{ok:boolean, reason?:string, total?:number}}
 */
export function validateResult(values, options = {}) {
  if (!values || typeof values !== 'object') return { ok: false, reason: 'no values' };
  const ids = Object.keys(values);
  if (ids.length === 0) return { ok: false, reason: 'no players' };

  const expected = options.expectedPlayerIds;
  if (expected) {
    if (ids.length !== expected.length) return { ok: false, reason: 'player count mismatch' };
    for (const id of expected) {
      if (!(id in values)) return { ok: false, reason: `missing player ${id}` };
    }
  }

  for (const id of ids) {
    const check = validatePlayerProbability(values[id]);
    if (!check.ok) return { ok: false, reason: `${id}: ${check.reason}` };
  }

  const total = ids.reduce((acc, id) => acc + values[id].combined, 0);
  if (!Number.isFinite(total)) return { ok: false, reason: 'total is not finite' };
  if (Math.abs(total - 100) > (options.tolerance ?? TOTAL_TOLERANCE)) {
    return { ok: false, reason: `total ${total.toFixed(3)} is not within ${options.tolerance ?? TOTAL_TOLERANCE} of 100`, total };
  }

  return { ok: true, total };
}

/**
 * Validate the shape of a probability payload before it is emitted.
 * Used defensively in the socket layer so a malformed object can never be sent.
 */
export function isValidPayload(payload) {
  if (!payload || typeof payload !== 'object') return false;
  if (typeof payload.gameId !== 'string' || payload.gameId === '') return false;
  if (!Number.isInteger(payload.stateVersion)) return false;
  if (!validatePlayerProbability(payload.probability).ok) return false;
  if (!payload.confidence || typeof payload.confidence !== 'object') return false;
  const { simulationCount, behavioralMoves, behavioralData } = payload.confidence;
  // 0 is valid and meaningful: a completed game is not re-simulated, and the UI
  // reports that honestly instead of pretending a run happened.
  if (!Number.isInteger(simulationCount) || simulationCount < 0) return false;
  if (!Number.isInteger(behavioralMoves) || behavioralMoves < 0) return false;
  if (typeof behavioralData !== 'string' || behavioralData === '') return false;
  return true;
}
