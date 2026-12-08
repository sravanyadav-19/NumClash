/**
 * Deterministic pseudo-random number generator (sfc32, seedable).
 *
 * Why not Math.random: every probability figure the UI shows must be
 * reproducible in a test. A seeded run and an unseeded run use identical code;
 * only the seed differs. sfc32 was chosen because it has a 128-bit state, passes
 * PractRand, and needs no dependencies.
 *
 * Reference: Chris Doty-Humphrey's Small Fast Counting generator.
 */

/** Hash a string or number into four 32-bit state words. */
export function hashSeed(seed) {
  const text = String(seed);
  let h1 = 0x9e3779b9;
  let h2 = 0x85ebca6b;
  let h3 = 0xc2b2ae35;
  let h4 = 0x27d4eb2f;
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
    h3 = Math.imul(h3 ^ c, 3812015801);
    h4 = Math.imul(h4 ^ c, 2246822519);
  }
  return [h1 >>> 0, h2 >>> 0, h3 >>> 0, h4 >>> 0];
}

/**
 * Create a seeded generator.
 *
 * @param {string|number} seed any stable seed for reproducible results
 * @returns {() => number} function returning floats in [0, 1)
 */
export function createRng(seed = 0) {
  let [a, b, c, d] = hashSeed(seed);

  const next = () => {
    // sfc32 core
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };

  // Discard the first few outputs, a standard sfc32 warm-up.
  for (let i = 0; i < 12; i += 1) next();

  return next;
}

/**
 * Integer in [1, maxInclusive] from a [0,1) source.
 * Computed so that `max` maps exactly to a legal move: the game's legal range
 * is always 1..min(10, remaining), never 0-based.
 */
export function randomInt(rng, maxInclusive) {
  return 1 + Math.floor(rng() * maxInclusive);
}
