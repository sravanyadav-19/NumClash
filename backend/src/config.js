/**
 * Server configuration. Every value is overridable by environment variable so
 * the same build can run in dev, CI and production.
 */

const int = (value, fallback) => {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

export const config = {
  port: int(process.env.PORT, 4000),
  host: process.env.HOST ?? '0.0.0.0',

  /**
   * A room is deleted after this much inactivity (no joins, leaves, moves or
   * successful reconnects). Prevents unbounded memory growth from abandoned
   * games. Configurable, as required.
   */
  roomInactivityMs: int(process.env.ROOM_INACTIVITY_MS, 30 * 60 * 1000), // 30 min

  /** How often the sweeper looks for expired rooms. */
  sweepIntervalMs: int(process.env.ROOM_SWEEP_INTERVAL_MS, 60 * 1000),

  /** Hard ceiling on concurrent rooms — a resource guard, not a game rule. */
  maxRooms: int(process.env.MAX_ROOMS, 5000),

  /**
   * Win Probability feature.
   *
   * Simulations are per model (random and strategic), so a value of 10000 means
   * 20,000 simulated matches per accepted move. The default is the specified
   * 10,000 and it is never silently reduced: lowering it is an explicit
   * configuration choice, visible at /api/config.
   */
  probabilityEnabled: (process.env.PROBABILITY_ENABLED ?? 'true') !== 'false',
  probabilitySimulations: int(process.env.PROBABILITY_SIMULATIONS, 10_000),
  probabilityAlpha: Number.parseFloat(process.env.PROBABILITY_ALPHA ?? '1') || 1,

  /** Socket.IO ping settings, tuned so a dropped tab is detected quickly. */
  pingIntervalMs: int(process.env.PING_INTERVAL_MS, 20000),
  pingTimeoutMs: int(process.env.PING_TIMEOUT_MS, 25000),

  /**
   * Allowed browser origins.
   *
   * - Unset (default `*`): any origin, which is what same-origin and preview
   *   proxy setups need.
   * - Single origin:  CORS_ORIGIN=https://numclash.vercel.app
   * - Several origins, comma separated — useful when a Vercel project is also
   *   served from preview URLs:
   *       CORS_ORIGIN=https://numclash.vercel.app,https://numclash-git-main-you.vercel.app
   *   Trailing slashes are ignored, and an entry may end in `*` as a prefix
   *   wildcard, e.g. https://numclash-*.vercel.app
   *
   * Parsed by `parseCorsOrigin()` below.
   */
  corsOrigin: process.env.CORS_ORIGIN ?? '*',

  /**
   * Optional path to the built frontend. If it exists the backend serves it,
   * which is the simplest single-service deployment (one URL, no CORS).
   * Run `npm run build` in ../frontend first, or leave it absent and host the
   * frontend separately (then set CORS_ORIGIN below).
   */
  clientDist: process.env.CLIENT_DIST ?? new URL('../../frontend/dist/', import.meta.url).pathname,
};

/**
 * Turn the CORS_ORIGIN string into something the `cors` package understands:
 * `'*'`, a single string, an array of strings, or a predicate for wildcards.
 */
export function parseCorsOrigin(raw = config.corsOrigin) {
  const value = String(raw ?? '').trim();
  if (!value || value === '*') return '*';

  const list = value
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter(Boolean);

  if (list.length === 0) return '*';
  if (list.length === 1 && !list[0].includes('*')) return list[0];

  const exact = new Set(list.filter((entry) => !entry.includes('*')));
  const wildcards = list
    .filter((entry) => entry.includes('*'))
    .map((entry) => new RegExp(`^${entry.split('*').map(escapeRegex).join('.*')}$`));

  // A function is required so wildcard entries can be matched.
  return (origin, callback) => {
    // No Origin header: same-origin requests, curl, and health checks.
    if (!origin) return callback(null, true);
    const normalised = String(origin).replace(/\/+$/, '');
    const allowed = exact.has(normalised) || wildcards.some((re) => re.test(normalised));
    return callback(null, allowed);
  };
}

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Documented disconnection policy (surfaced in the README and the UI):
 *
 *  - A disconnected player keeps their seat, their score and their turn.
 *  - Their turn is NEVER auto-skipped: no timeout-based pass, because skipping
 *    would silently change who wins an exact-target game.
 *  - They may reconnect with their stored session token and resume immediately.
 *  - If the HOST disconnects the room stays alive and playable (the engine does
 *    not need a host to advance); clients show a warning and host-only actions
 *    stay disabled until the host returns.
 */
export const DISCONNECTION_POLICY = Object.freeze({
  autoSkipTurns: false,
  hostTransferOnDisconnect: false,
  reconnectWindowMs: config.roomInactivityMs,
});
