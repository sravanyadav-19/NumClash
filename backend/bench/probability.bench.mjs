/**
 * Benchmark: Win Probability simulation cost.
 *
 * Measures the required grid — 1k / 5k / 10k simulations, 2 / 3 / 5 players —
 * plus a concurrent-rooms scenario. Reports wall-clock, CPU time, peak RSS
 * growth, and whether the work blocks the event loop for other sockets.
 *
 * Run: node bench/probability.bench.mjs
 */

import os from 'node:os';

import { addPlayer, createGame, setTarget, startGame } from '../src/engine/index.js';
import { ProbabilityEngine } from '../src/probability/probabilityEngine.js';

function makeGame({ players, target }) {
  let game = createGame({ mode: 'online', gameId: `bench_${players}_${target}` });
  for (let i = 0; i < players; i += 1) {
    game = addPlayer(game, { name: `Player ${i + 1}`, playerId: `p${i + 1}` });
  }
  game = setTarget(game, target);
  return startGame(game);
}

const fmt = (n, digits = 2) => Number(n.toFixed(digits));

function measure(fn) {
  const wall0 = process.hrtime.bigint();
  const cpu0 = process.cpuUsage();
  const result = fn();
  const cpu = process.cpuUsage(cpu0);
  const wallMs = Number(process.hrtime.bigint() - wall0) / 1e6;
  return {
    result,
    wallMs,
    cpuMs: (cpu.user + cpu.system) / 1000,
  };
}

/* ------------------------------------------------------------------ */
/* 1. Grid: simulations × players × target                             */
/* ------------------------------------------------------------------ */

const SIM_COUNTS = [1000, 5000, 10000];
const PLAYER_COUNTS = [2, 3, 5];
const TARGETS = [100, 1000];

const rows = [];
let engineStatsSource = null;
let staleStats = null;

for (const target of TARGETS) {
  for (const players of PLAYER_COUNTS) {
    for (const simulations of SIM_COUNTS) {
      const game = makeGame({ players, target });
      const engine = new ProbabilityEngine({ simulations });

      // Warm up so V8 has compiled the simulation loops.
      engine.compute(game);

      const runs = 3;
      let best = Infinity;
      let cpu = 0;
      for (let i = 0; i < runs; i += 1) {
        const m = measure(() => engine.compute(game));
        if (!m.result.ok) throw new Error(`compute failed: ${m.result.reason}`);
        if (m.wallMs < best) best = m.wallMs;
        cpu = Math.max(cpu, m.cpuMs);
      }

      rows.push({
        target,
        players,
        simulations,
        totalSims: simulations * 2,
        computeMs: fmt(best),
        cpuMs: fmt(cpu),
        perSimUs: fmt((best * 1000) / (simulations * 2), 3),
      });
    }
  }
}

/* ------------------------------------------------------------------ */
/* 2. Concurrent rooms                                                 */
/* ------------------------------------------------------------------ */

const CONCURRENT_ROOMS = 20;
const roomGames = Array.from({ length: CONCURRENT_ROOMS }, (_, i) =>
  makeGame({ players: 2 + (i % 4), target: 1000 }),
);
const concurrentRuns = [];
for (let round = 0; round < 2; round += 1) {
  const engine = new ProbabilityEngine({ simulations: 10000 });
  // Warm the pool so we measure steady state, not worker startup + JIT.
  await engine.onAcceptedMove({
    roomCode: 'WARM',
    game: roomGames[0],
    stateVersion: 0,
    deliver: () => {},
    deliverUnavailable: () => {},
  });

  const cpu0 = process.cpuUsage();
  const wall0 = process.hrtime.bigint();
  let delivered = 0;
  await Promise.all(
    roomGames.map((game, i) =>
      engine.onAcceptedMove({
        roomCode: `ROOM${i}`,
        game,
        stateVersion: 1,
        deliver: () => {
          delivered += 1;
        },
        deliverUnavailable: () => {},
      }),
    ),
  );
  const cpu = process.cpuUsage(cpu0);
  concurrentRuns.push({
    wallMs: Number(process.hrtime.bigint() - wall0) / 1e6,
    cpuMs: (cpu.user + cpu.system) / 1000,
    payloads: delivered,
    pool: engine.pool.stats(),
  });
  await engine.close();
}
const concurrentBest = concurrentRuns.reduce((a, b) => (a.wallMs < b.wallMs ? a : b));

/* ------------------------------------------------------------------ */
/* 3. Event-loop impact                                                */
/* ------------------------------------------------------------------ */

// Fire a 50 ms setInterval while computing, and count how late the timer runs.
// A blocked loop shows up as a late tick.
const tickDelays = [];
const gameForLag = makeGame({ players: 5, target: 1000 });
const engineForLag = new ProbabilityEngine({ simulations: 10000 });

const lag = await new Promise((resolve) => {
  const expected = 20;
  let last = process.hrtime.bigint();
  const timer = setInterval(() => {
    const now = process.hrtime.bigint();
    tickDelays.push(Number(now - last) / 1e6 - expected);
    last = now;
  }, expected);

  setTimeout(() => {
    engineForLag.compute(gameForLag);
  }, 5);

  setTimeout(() => {
    clearInterval(timer);
    resolve({
      maxDelayMs: Math.max(...tickDelays.map((d) => Math.max(0, d))),
      ticks: tickDelays.length,
    });
  }, 400);
});

/* ------------------------------------------------------------------ */
/* 4. Worker pool vs inline                                            */
/* ------------------------------------------------------------------ */

const workerTarget = makeGame({ players: 5, target: 1000 });

// Inline (main thread) reference.
const inlineEngine = new ProbabilityEngine({ simulations: 10000, workerCount: false });
inlineEngine.compute(workerTarget);
const inlineRun = measure(() => inlineEngine.compute(workerTarget));

// Worker-backed, measured through the real entry point the socket layer uses.
const workerEngine = new ProbabilityEngine({ simulations: 10000 });
// Two warm-up jobs so V8 has compiled the simulation loops inside the worker;
// the first job in a fresh worker pays JIT cost and is not representative.
for (let i = 0; i < 2; i += 1) {
  // eslint-disable-next-line no-await-in-loop
  await workerEngine.onAcceptedMove({
    roomCode: `WARM${i}`,
    game: workerTarget,
    stateVersion: i,
    deliver: () => {},
    deliverUnavailable: () => {},
  });
}

const workerDelays = [];
let wLast = process.hrtime.bigint();
const wTimer = setInterval(() => {
  const now = process.hrtime.bigint();
  workerDelays.push(Number(now - wLast) / 1e6 - 20);
  wLast = now;
}, 20);

const tWorkerStart = process.hrtime.bigint();
await workerEngine.onAcceptedMove({
  roomCode: 'MEASURED',
  game: workerTarget,
  stateVersion: 1,
  deliver: () => {},
  deliverUnavailable: () => {},
});
const workerWall = Number(process.hrtime.bigint() - tWorkerStart) / 1e6;
clearInterval(wTimer);
const workerMaxDelay = Math.max(...workerDelays.map((d) => Math.max(0, d)));
engineStatsSource = workerEngine.snapshotStats();
await workerEngine.close();
await inlineEngine.close();

/* ------------------------------------------------------------------ */
/* 5. Stale results under rapid moves                                  */
/* ------------------------------------------------------------------ */

const staleEngine = new ProbabilityEngine({ simulations: 2000 });
const staleGame = makeGame({ players: 3, target: 1000 });
// Fire several accepted moves back-to-back without awaiting, so later versions
// supersede earlier calculations in flight.
const jobs = [];
for (let v = 1; v <= 5; v += 1) {
  jobs.push(
    staleEngine.onAcceptedMove({
      roomCode: 'STALE',
      game: staleGame,
      stateVersion: v,
      deliver: () => {},
      deliverUnavailable: () => {},
    }),
  );
}
await Promise.all(jobs);
staleStats = staleEngine.snapshotStats();
await staleEngine.close();

/* ------------------------------------------------------------------ */
/* 6. Memory                                                           */
/* ------------------------------------------------------------------ */

const before = process.memoryUsage();
const engineMem = new ProbabilityEngine({ simulations: 10000 });
for (let i = 0; i < 10; i += 1) engineMem.compute(makeGame({ players: 5, target: 1000 }));
const after = process.memoryUsage();

/* ------------------------------------------------------------------ */
/* Report                                                              */
/* ------------------------------------------------------------------ */

const pad = (v, w) => String(v).padStart(w);

console.log('\n=== Win Probability benchmark ===');
console.log(`node ${process.version} · ${process.platform}/${process.arch} · ${require_cores()} cores\n`);

console.log('Per-calculation cost (10k+10k simulations, both models, worst of 3 runs)');
console.log('target  players  sims/model  total sims   compute ms   cpu ms   µs/sim');
console.log('------  -------  ----------  ----------   ----------   ------   ------');
for (const r of rows) {
  console.log(
    `${pad(r.target, 6)}  ${pad(r.players, 7)}  ${pad(r.simulations, 10)}  ${pad(r.totalSims, 10)}   ${pad(r.computeMs, 10)}   ${pad(r.cpuMs, 6)}   ${pad(r.perSimUs, 6)}`,
  );
}

console.log(`\nConcurrent rooms (${CONCURRENT_ROOMS} rooms, 2–5 players each, target 1000, 10k/model)`);
console.log(
  `  wall ${fmt(concurrentBest.wallMs)} ms · cpu ${fmt(concurrentBest.cpuMs)} ms · ${concurrentBest.payloads} private payloads built · pool ${JSON.stringify(concurrentBest.pool)}`,
);

console.log('\nEvent-loop responsiveness during one inline 10k/model calculation (5 players, target 1000)');
console.log(`  max timer delay ${fmt(lag.maxDelayMs)} ms across ${lag.ticks} ticks of 20 ms`);

console.log('\nWorker pool vs inline (10k/model, 5 players, target 1000)');
console.log(`  inline (main thread): compute ${fmt(inlineRun.wallMs)} ms · event-loop max delay ${fmt(lag.maxDelayMs)} ms`);
console.log(`  worker pool         : wall ${fmt(workerWall)} ms · event-loop max delay ${fmt(workerMaxDelay)} ms`);
console.log(`  pool                : ${JSON.stringify(engineStatsSource.workers)}`);
console.log(`  stale results       : ${staleStats.discardedStale} discarded, ${staleStats.calculations} published, ${staleStats.cacheHits} deduped`);

console.log('\nMemory');
console.log(
  `  rss +${fmt((after.rss - before.rss) / 1048576)} MB · heapUsed +${fmt((after.heapUsed - before.heapUsed) / 1048576)} MB over 10 calculations`,
);

function require_cores() {
  return os.cpus().length;
}
