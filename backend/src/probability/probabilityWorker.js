/**
 * Worker thread entry point.
 *
 * Receives one job, computes it with the shared core, posts the result back.
 * Nothing here touches game state, sockets, or shared memory: the worker gets a
 * plain snapshot and returns plain numbers, so a crashed or hung worker can
 * never corrupt a room.
 */

import { parentPort } from 'node:worker_threads';

import { calculateProbability } from './probabilityCore.js';

if (parentPort) {
  parentPort.on('message', (message) => {
    const { id, input } = message ?? {};
    try {
      const started = process.hrtime.bigint();
      const result = calculateProbability(input);
      const durationMs = Number(process.hrtime.bigint() - started) / 1e6;
      parentPort.postMessage({ id, ok: true, result, durationMs, threadId: 0 });
    } catch (error) {
      parentPort.postMessage({ id, ok: false, reason: error?.message ?? 'worker failure', threadId: 0 });
    }
  });
}
