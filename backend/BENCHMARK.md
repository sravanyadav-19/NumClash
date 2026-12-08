# Win Probability — benchmark results

Measured on this machine with `npm run bench` (`bench/probability.bench.mjs`).
Raw output is committed verbatim alongside this file as `bench/RESULTS.txt`.

**Environment:** Node v20.20.2 · linux/x64 · **2 CPU cores** · `node --test` V8 defaults.
Simulation cost depends on both target size and core count, so absolute numbers here
should be read as *this* machine's numbers, not universal ones. The shape of the
results — and the inline-vs-worker comparison — is what matters.

Reproduce with:

```bash
cd backend && npm run bench
```

---

## 1. Cost per calculation

One calculation = 10,000 random simulations **+** 10,000 strategic simulations
(20,000 simulated matches), then a 50/50 blend. Best of 3 runs, after warm-up.

| Target | Players | Sims/model | Total sims | Compute (ms) | CPU (ms) | µs/sim |
|---:|---:|---:|---:|---:|---:|---:|
| 100 | 2 | 1,000 | 2,000 | 6.04 | 21.50 | 3.02 |
| 100 | 2 | 5,000 | 10,000 | 21.59 | 24.18 | 2.16 |
| 100 | 2 | 10,000 | 20,000 | **42.39** | 46.32 | 2.12 |
| 100 | 3 | 10,000 | 20,000 | 43.02 | 45.34 | 2.15 |
| 100 | 5 | 10,000 | 20,000 | 45.51 | 46.21 | 2.28 |
| 1000 | 2 | 1,000 | 2,000 | 39.25 | 40.67 | 19.63 |
| 1000 | 2 | 5,000 | 10,000 | 194.02 | 214.57 | 19.40 |
| 1000 | 2 | 10,000 | 20,000 | **390.63** | 416.24 | 19.53 |
| 1000 | 3 | 10,000 | 20,000 | 403.79 | 462.37 | 20.19 |
| 1000 | 5 | 10,000 | 20,000 | **418.48** | 461.88 | 20.92 |

**Reading these numbers:**

- Cost is dominated by the **target size**, not the player count: a target-1000
  match needs ~10× the moves per simulation of a target-100 match. Player count
  barely moves the needle (~7% from 2 to 5 players) because the round-robin walk
  to the target is the same length regardless of how many players share it.
- At the common preset targets (50–500), one calculation costs **~40–200 ms** of
  one core.
- At target 1000 it costs **~400 ms**. This is the worst realistic case and is
  why the worker pool is not optional.

## 2. Event-loop impact — the reason for worker threads

A 20 ms `setInterval` was run while one 10,000-simulation calculation executed,
measuring the worst late tick.

| Where the calculation ran | Calculation wall time | Worst timer delay |
|---|---:|---:|
| Inline on the main thread | 443 ms | **434 ms** |
| In the worker pool | 516 ms | **3.7 ms** |

This is the whole argument for the pool: the computation is ~16% *slower* in a
worker (postMessage + clone overhead), but the server stays responsive. Inline,
every other socket in every other room stalls for the full duration of a move.
With the pool, the stall is 3.7 ms — under one animation frame.

## 3. Concurrency

20 rooms, 2–5 players each, target 1000, 10,000 simulations per model, all
calculations requested at once:

| Metric | Value |
|---|---|
| Total wall time | 9,996 ms |
| Total CPU | 10,003 ms |
| Private payloads built | 70 |
| Pool size | 1 worker |
| Max queue depth | 19 |
| Failures | 0 |

With **one** worker the 20 jobs serialise: 20 × ~500 ms ≈ 10 s. That is the
intended behaviour — the cap keeps CPU bounded instead of spawning 20 workers and
starving the event loop. Queueing is recorded in `stats.workers.maxQueueDepth`,
and in real play a queued job for a room is superseded by a newer move rather
than being computed against stale input.

**On a 2-core box the pool is size 1** (`cpus - 1`). On a typical 4-core Render
instance it is 3, so four concurrent rooms compute in parallel. This is the main
lever for throughput and it scales linearly with cores.

## 4. Stale results

Five accepted moves for the same room, fired back-to-back without awaiting:

| Metric | Value |
|---|---|
| Calculations published | 1 |
| **Stale results discarded** | **4** |
| Failures | 0 |

Four of five results were correctly thrown away: version 1–4 were superseded
before delivery, and only the figure matching the current `stateVersion` reached
a player. This is the mechanism that makes "never show an outdated result as
current" true rather than aspirational.

## 5. Cache / dedupe

Requests with identical inputs (same position, same version) reuse the stored
result: `stats.cacheHits` increments and no simulation runs. Covered by the test
`skips recomputation for identical inputs (dedupe)`.

## 6. Memory

10 consecutive calculations at 10,000 simulations/model, 5 players, target 1000:

| Metric | Value |
|---|---|
| RSS growth | +2.32 MB |
| Heap growth | +0.45 MB |

Worker threads hold their own heap; RSS growth here is bounded and does not
accumulate linearly with the number of calculations.

---

## What is NOT measured here

Stated explicitly so nothing is overstated:

- **No load test with real browser clients.** The socket-level latency numbers
  in the report come from an end-to-end Playwright run on localhost, not a
  soak test with hundreds of sockets.
- **No multi-passenger/multi-instance measurement.** The engine is per-process
  and rooms are in memory; scaling beyond one instance needs the Redis seam in
  `backend/src/rooms/store.js` plus a job queue, which is not implemented.
- **No profiling of the V8 heap** (no `--prof` / flame graph). The µs/sim figure
  is wall-clock derived.
- Numbers were taken on a **2-core** machine. A machine with more cores will show
  the same per-calculation cost but better concurrency, because the pool size is
  `cpus - 1`.
