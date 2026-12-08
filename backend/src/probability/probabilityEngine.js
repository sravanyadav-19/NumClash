/**
 * Probability engine — orchestration, versioning, worker offload and staleness.
 *
 * Contract with the rest of the server:
 *   · `onAcceptedMove(room)` is called once per accepted move, after the state
 *     has already been replaced by the engine. It never mutates room state.
 *   · Results are delivered per player through the `deliver` callback, owned by
 *     the socket layer. The engine only deals in player ids.
 *   · Every result carries the `stateVersion` it was computed from; anything
 *     older than the room's current version is discarded before delivery.
 *
 * Execution model:
 *   · Calculations run in a worker pool (default: CPU count - 1, min 1), so the
 *     main event loop keeps serving sockets. Measured need: 10k+10k simulations
 *     at target 1000 costs ~435 ms of CPU and stalled a 50 ms interval by
 *     385 ms when run inline (bench/probability.bench.mjs).
 *   · The pool is capped: a job that arrives while every worker is busy waits in
 *     a FIFO queue, one queued job per room (a newer move replaces an older
 *     pending request, so stale work is never even started).
 *   · Identical input at the same version is deduped: the stored result is
 *     re-delivered instead of recomputed.
 *   · If workers are unavailable the engine falls back to in-process calculation
 *     and records that in `stats.workerFallbacks`. It never silently reduces the
 *     simulation count.
 *
 * Adaptive computation: none. The simulation count is whatever configuration
 * says, always. If a calculation cannot finish inside `timeoutMs` the worker is
 * recycled and the affected players are told the update failed.
 */

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

import { STATUS } from '../engine/index.js';
import {
  BEHAVIORAL_LABELS,
  classifyBehavioralData,
  collectFrequencies,
} from './behaviorModel.js';
import { calculateProbability } from './probabilityCore.js';

/** Default per-model simulation count. Never silently reduced. */
export const DEFAULT_SIMULATIONS = 10_000;

/** How many player-facing results are kept per room for reconnect replay. */
const MAX_LAST_RESULTS = 32;

const WORKER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), 'probabilityWorker.js');

class WorkerPool {
  /**
   * @param {object} [options]
   * @param {number} [options.size] worker count
   * @param {number} [options.timeoutMs] per-job deadline
   */
  constructor(options = {}) {
    this.size = Math.max(1, options.size ?? Math.max(1, (os.cpus()?.length ?? 2) - 1));
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.workers = [];
    this.queue = [];
    this.jobId = 0;
    this.enabled = true;
    this.failures = 0;
    this.jobsCompleted = 0;
    this.maxQueueDepth = 0;
  }

  /** Spin up lazily so importing the engine never costs threads in tests. */
  ensureStarted() {
    if (!this.enabled || this.workers.length > 0) return this.workers.length > 0;
    for (let i = 0; i < this.size; i += 1) {
      const worker = new Worker(WORKER_PATH);
      worker.on('message', (message) => this.#onMessage(worker, message));
      worker.on('error', (error) => this.#onError(worker, error));
      worker.on('exit', () => {
        this.workers = this.workers.filter((w) => w !== worker);
      });
      worker.busy = null;
      // An idle worker must never keep the process alive: without this the
      // server cannot shut down, and `node --test` reports a timeout instead of
      // the real result.
      worker.unref();
      this.workers.push(worker);
    }
    return true;
  }

  #onMessage(worker, message) {
    const job = worker.busy;
    worker.busy = null;
    // Unref before any early return: a worker that answered a job nobody is
    // waiting for must still stop holding the process open.
    if (typeof worker.unref === 'function') worker.unref();
    if (!job) return;
    clearTimeout(job.timer);
    this.jobsCompleted += 1;
    if (message?.ok) job.resolve(message.result);
    else job.reject(new Error(message?.reason ?? 'worker failure'));
    this.#drain();
  }

  #onError(worker, error) {
    this.failures += 1;
    const job = worker.busy;
    worker.busy = null;
    if (job) {
      clearTimeout(job.timer);
      job.reject(error instanceof Error ? error : new Error(String(error)));
    }
    // Replace the broken worker so later jobs are not affected.
    this.workers = this.workers.filter((w) => w !== worker);
    try {
      worker.terminate();
    } catch {
      /* already gone */
    }
    this.#drain();
  }

  #drain() {
    while (this.queue.length > 0) {
      const free = this.workers.find((w) => !w.busy);
      if (!free) return;
      const job = this.queue.shift();
      this.#run(free, job);
    }
  }

  #run(worker, job) {
    this.jobId += 1;
    const id = this.jobId;
    worker.busy = job;
    if (typeof worker.ref === 'function') worker.ref();
    const timer = setTimeout(() => {
      if (worker.busy !== job) return;
      worker.busy = null;
      this.failures += 1;
      job.reject(new Error('calculation timed out'));
      // A wedged worker is replaced rather than trusted again.
      this.workers = this.workers.filter((w) => w !== worker);
      worker.terminate();
      this.#drain();
    }, this.timeoutMs);

    job.timer = timer;
    try {
      worker.postMessage({ id, input: job.input });
    } catch (error) {
      clearTimeout(timer);
      worker.busy = null;
      job.reject(error);
    }
  }

  /**
   * @param {object} input plain, cloneable job input
   * @returns {Promise<object>}
   */
  run(input) {
    if (!this.ensureStarted()) return Promise.reject(new Error('workers disabled'));
    return new Promise((resolve, reject) => {
      this.queue.push({ input, resolve, reject });
      this.maxQueueDepth = Math.max(this.maxQueueDepth, this.queue.length);
      this.#drain();
    });
  }

  stats() {
    return {
      size: this.size,
      busy: this.workers.filter((w) => w.busy).length,
      queued: this.queue.length,
      jobsCompleted: this.jobsCompleted,
      failures: this.failures,
      maxQueueDepth: this.maxQueueDepth,
    };
  }

  async close() {
    this.enabled = false;
    const workers = this.workers;
    this.workers = [];
    await Promise.all(workers.map((w) => w.terminate().catch(() => {})));
  }
}

export class ProbabilityEngine {
  /**
   * @param {object} [options]
   * @param {number} [options.simulations=10000] per model
   * @param {number} [options.alpha=1] Laplace smoothing
   * @param {number|false} [options.workerCount] pool size; false = in-process
   * @param {number} [options.timeoutMs=10000] per-calculation deadline
   * @param {() => number} [options.now]
   */
  constructor(options = {}) {
    this.simulations = Math.max(1, Math.floor(options.simulations ?? DEFAULT_SIMULATIONS));
    this.alpha = options.alpha ?? 1;
    this.timeoutMs = options.timeoutMs ?? 10_000;
    this.now = options.now ?? (() => Date.now());

    /**
     * Calculation seam. Tests replace it to exercise failure handling without
     * touching the real math; production always uses the shared core.
     */
    this.calculate = options.calculate ?? calculateProbability;

    this.pool =
      options.workerCount === false
        ? null
        : new WorkerPool({
            size: typeof options.workerCount === 'number' ? options.workerCount : undefined,
            timeoutMs: this.timeoutMs,
          });

    /** @type {Map<string, object>} per-room bookkeeping */
    this.rooms = new Map();

    this.stats = {
      calculations: 0,
      discardedStale: 0,
      cacheHits: 0,
      failures: 0,
      workerFallbacks: 0,
      inProcessCalculations: 0,
      totalDurationMs: 0,
    };
  }

  /* ---------------------------------------------------------------- */
  /* per-room bookkeeping                                               */
  /* ---------------------------------------------------------------- */

  ensureRoom(roomCode) {
    let entry = this.rooms.get(roomCode);
    if (!entry) {
      entry = {
        version: 0,
        // -1 so version 0 (a brand-new game) counts as a fresh input.
        ingameVersion: -1,
        running: false,
        pendingJob: null,
        lastResults: new Map(),
        discarded: 0,
        calculations: 0,
        lastDurationMs: 0,
        lastInputKey: null,
      };
      this.rooms.set(roomCode, entry);
    }
    return entry;
  }

  forgetRoom(roomCode) {
    this.rooms.delete(roomCode);
  }

  /** A new round must not inherit the previous round's figures. */
  resetRoom(roomCode) {
    const entry = this.rooms.get(roomCode);
    if (!entry) return;
    entry.lastResults.clear();
    entry.pendingJob = null;
    entry.discarded = 0;
    entry.calculations = 0;
    entry.lastDurationMs = 0;
    entry.lastInputKey = null;
    entry.ingameVersion = -1;
  }

  /* ---------------------------------------------------------------- */
  /* input construction                                                 */
  /* ---------------------------------------------------------------- */

  /**
   * Turn a game position into a cloneable job input.
   * Pure — never mutates `game`.
   */
  buildInput(game, options = {}) {
    const frequencies = collectFrequencies(game);
    const frequencyRecord = {};
    for (const [playerId, table] of frequencies.counts) frequencyRecord[playerId] = table;

    return {
      input: {
        targetNumber: game.targetNumber,
        score: game.currentScore,
        playerIds: game.players.map((p) => p.playerId),
        activeIndex: game.currentPlayerIndex,
        frequencies: frequencyRecord,
        simulations: Math.max(1, Math.floor(options.simulations ?? this.simulations)),
        alpha: this.alpha,
        seed: options.seed ?? 0,
      },
      frequencies,
    };
  }

  /** Deterministic identity of a job, for duplicate-work avoidance. */
  static inputKey(input) {
    return [
      input.targetNumber,
      input.score,
      input.activeIndex,
      input.simulations,
      input.alpha,
      input.seed,
      input.playerIds.join(','),
      input.playerIds.map((id) => (input.frequencies[id] ?? []).join('|')).join(';'),
    ].join('#');
  }

  /* ---------------------------------------------------------------- */
  /* synchronous calculation (tests, fallback)                          */
  /* ---------------------------------------------------------------- */

  /**
   * Compute every player's probability synchronously.
   *
   * @param {object} game engine state (read-only)
   * @param {object} [options]
   * @returns {object} result with `values` and `confidenceFor`
   */
  compute(game, options = {}) {
    const started = process.hrtime.bigint();
    this.stats.inProcessCalculations += 1;

    if (!game || !Array.isArray(game.players) || game.players.length === 0) {
      return { ok: false, reason: 'no players' };
    }

    // A completed game is not re-simulated: the outcome is known.
    if (game.status === STATUS.COMPLETED) {
      const frequencies = collectFrequencies(game);
      const values = {};
      for (const player of game.players) {
        const won = game.winner?.playerId === player.playerId;
        values[player.playerId] = {
          random: won ? 100 : 0,
          strategic: won ? 100 : 0,
          combined: won ? 100 : 0,
        };
      }
      return this.#completedResult(game, values, frequencies);
    }

    if (game.status !== STATUS.ACTIVE) return { ok: false, reason: 'game not active' };

    const { input, frequencies } = this.buildInput(game, options);
    const core = calculateProbability(input);
    if (!core.ok) return core;

    return {
      ok: true,
      completed: false,
      values: core.values,
      frequencies,
      simulationCount: core.simulationCount,
      durationMs: Number(process.hrtime.bigint() - started) / 1e6,
      confidenceFor: (playerId) => this.#confidence(frequencies, playerId, core.simulationCount),
    };
  }

  #confidence(frequencies, playerId, simulationCount) {
    const observed = frequencies.totals.get(playerId) ?? 0;
    const behavioralData = classifyBehavioralData(observed);
    return {
      simulationCount,
      behavioralMoves: observed,
      behavioralData,
      behavioralLabel: BEHAVIORAL_LABELS[behavioralData],
    };
  }

  #completedResult(game, values, frequencies) {
    return {
      ok: true,
      completed: true,
      winnerId: game.winner?.playerId ?? null,
      values,
      frequencies,
      durationMs: 0,
      // Honest: nothing was simulated because the result is already known.
      confidenceFor: (playerId) => this.#confidence(frequencies, playerId, 0),
    };
  }

  /* ---------------------------------------------------------------- */
  /* payload                                                            */
  /* ---------------------------------------------------------------- */

  /**
   * Build the private payload for one recipient.
   *
   * @returns {object} shape documented in the feature spec
   */
  buildPayload({ gameId, stateVersion, result, playerId, previous = null }) {
    const value = result.values[playerId] ?? { random: 0, strategic: 0, combined: 0 };
    const combined = value.combined;
    const change = previous === null || previous === undefined ? null : combined - previous;

    return {
      gameId,
      stateVersion,
      probability: { random: value.random, strategic: value.strategic, combined },
      change,
      confidence: result.confidenceFor(playerId),
      completed: Boolean(result.completed),
      winnerId: result.completed ? (result.winnerId ?? null) : null,
      calculatedAt: this.now(),
    };
  }

  /** Attach the per-player derived helpers a computed core result needs. */
  #wrap(core, game, frequencies, durationMs) {
    return {
      ok: true,
      completed: false,
      values: core.values,
      frequencies,
      simulationCount: core.simulationCount,
      durationMs,
      confidenceFor: (playerId) => this.#confidence(frequencies, playerId, core.simulationCount),
    };
  }

  /* ---------------------------------------------------------------- */
  /* accepted-move entry point (asynchronous, worker-backed)            */
  /* ---------------------------------------------------------------- */

  /**
   * Recalculate and deliver after an accepted move.
   *
   * Called once per accepted move for the whole room, not per player: every
   * player's figure changes when anyone moves.
   *
   * @param {object} params
   * @param {string} params.roomCode
   * @param {object} params.game engine state, already advanced
   * @param {number} [params.stateVersion] defaults to the game's turnRevision
   * @param {(playerId:string, payload:object) => void} params.deliver
   * @param {(playerId:string, reason:string) => void} [params.deliverUnavailable]
   * @returns {Promise<object>}
   */
  async onAcceptedMove({ roomCode, game, stateVersion, deliver, deliverUnavailable }) {
    const entry = this.ensureRoom(roomCode);
    const version = Number.isInteger(stateVersion) ? stateVersion : game.turnRevision;

    if (!game || !Array.isArray(game.players) || game.players.length === 0) {
      return { delivered: 0, reason: 'no players' };
    }

    // Completed game: freeze, no simulation, no worker.
    if (game.status === STATUS.COMPLETED) {
      entry.ingameVersion = version;
      return this.#publish({ entry, game, version, deliver, deliverUnavailable, result: this.compute(game) });
    }

    if (game.status !== STATUS.ACTIVE) return { delivered: 0, reason: 'game not active' };

    const { input, frequencies } = this.buildInput(game);
    const key = ProbabilityEngine.inputKey(input);

    // Identical inputs already answered: re-deliver, do not recompute.
    if (entry.lastInputKey === key && entry.lastResults.size > 0) {
      this.stats.cacheHits += 1;
      return this.#redeliver({ entry, game, version, deliver, key });
    }

    entry.ingameVersion = version;
    entry.lastInputKey = key;
    entry.running = true;

    const started = process.hrtime.bigint();
    let core;
    try {
      core = this.pool ? await this.pool.run(input) : this.calculate(input);
      if (this.pool === null) this.stats.inProcessCalculations += 1;
    } catch (error) {
      entry.running = false;
      // Workers unavailable (or a wedged job): fall back in-process rather than
      // leaving the player without an update. The simulation count is unchanged.
      if (this.pool) {
        this.stats.workerFallbacks += 1;
        try {
          core = this.calculate(input);
        } catch (inner) {
          return this.#fail({ game, deliverUnavailable, reason: inner?.message ?? 'calculation failed', entry });
        }
      } else {
        return this.#fail({ game, deliverUnavailable, reason: error?.message ?? 'calculation failed', entry });
      }
    }

    const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
    entry.running = false;

    // Staleness: a newer move superseded this result while it computed.
    if (entry.ingameVersion !== version) {
      entry.discarded += 1;
      this.stats.discardedStale += 1;
      return { delivered: 0, stale: true, durationMs, discarded: 1 };
    }

    if (!core || core.ok === false) {
      return this.#fail({ game, deliverUnavailable, reason: core?.reason ?? 'invalid result', entry });
    }

    const result = this.#wrap(core, game, frequencies, durationMs);
    return this.#publish({ entry, game, version, deliver, deliverUnavailable, result });
  }

  /** Deliver one computed result to every player, privately. */
  #publish({ entry, game, version, deliver, deliverUnavailable, result }) {
    if (!result?.ok) {
      return this.#fail({ game, deliverUnavailable, reason: result?.reason ?? 'invalid result' });
    }

    let delivered = 0;
    for (const player of game.players) {
      const previousPayload = entry.lastResults.get(player.playerId);
      const previous = previousPayload ? previousPayload.probability.combined : null;
      const payload = this.buildPayload({
        gameId: game.gameId,
        stateVersion: version,
        result,
        playerId: player.playerId,
        previous,
      });

      // Only this player's own values are in their payload.
      entry.lastResults.set(player.playerId, payload);
      if (deliver) {
        deliver(player.playerId, payload);
        delivered += 1;
      }
    }

    if (entry.lastResults.size > MAX_LAST_RESULTS) {
      const keep = [...entry.lastResults.keys()].slice(-MAX_LAST_RESULTS);
      entry.lastResults = new Map(keep.map((id) => [id, entry.lastResults.get(id)]));
    }

    entry.calculations += 1;
    entry.lastDurationMs = result.durationMs ?? 0;
    this.stats.calculations += 1;
    this.stats.totalDurationMs += result.durationMs ?? 0;

    return { delivered, durationMs: result.durationMs ?? 0, discarded: 0, stale: false };
  }

  /** Same input as last time: send the stored payloads again, freshly versioned. */
  #redeliver({ entry, game, version, deliver }) {
    let delivered = 0;
    for (const player of game.players) {
      const stored = entry.lastResults.get(player.playerId);
      if (!stored) continue;
      const payload = { ...stored, stateVersion: version, change: null };
      entry.lastResults.set(player.playerId, payload);
      if (deliver) {
        deliver(player.playerId, payload);
        delivered += 1;
      }
    }
    return { delivered, cached: true, durationMs: 0, discarded: 0 };
  }

  /**
   * Report a failure without destroying anything already shown.
   *
   * `entry.lastResults` is deliberately untouched: the last valid estimate stays
   * available for `probability:request`, a reconnect, or simply staying on
   * screen. Nothing is fabricated to fill the gap.
   */
  #fail({ game, deliverUnavailable, reason, entry }) {
    this.stats.failures += 1;
    if (entry) {
      // Forget the failed input so the same position can be retried.
      entry.lastInputKey = null;
    }
    if (deliverUnavailable) {
      for (const player of game.players) deliverUnavailable(player.playerId, reason);
    }
    return { delivered: 0, reason, durationMs: 0, discarded: 0 };
  }

  /* ---------------------------------------------------------------- */
  /* read access                                                        */
  /* ---------------------------------------------------------------- */

  /**
   * The stored payload for one player, for `probability:request` and reconnect.
   * Returns null when this player has no stored figure — never another's.
   */
  lastResultFor(roomCode, playerId) {
    const entry = this.rooms.get(roomCode);
    if (!entry) return null;
    const stored = entry.lastResults.get(playerId);
    return stored ? { ...stored } : null;
  }

  /** Metrics for the health endpoint. Contains no per-player values. */
  snapshotStats() {
    return {
      ...this.stats,
      averageDurationMs:
        this.stats.calculations > 0
          ? Number((this.stats.totalDurationMs / this.stats.calculations).toFixed(2))
          : 0,
      simulationsPerModel: this.simulations,
      roomsTracked: this.rooms.size,
      workers: this.pool ? this.pool.stats() : null,
    };
  }

  async close() {
    if (this.pool) await this.pool.close();
  }
}
