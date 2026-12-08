import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';

import cors from 'cors';
import express from 'express';
import { Server as SocketServer } from 'socket.io';

import { PREDEFINED_TARGETS, MAX_SELECTION, MIN_PLAYERS } from './engine/index.js';

import { DISCONNECTION_POLICY, config, parseCorsOrigin } from './config.js';
import { ProbabilityEngine } from './probability/probabilityEngine.js';
import { RoomManager } from './rooms/RoomManager.js';
import { registerSocketHandlers } from './sockets/handlers.js';

/**
 * Build the Express app + Socket.IO server. Exported separately from the
 * listener so integration tests can bind an ephemeral port.
 */
export function createApp(options = {}) {
  const app = express();
  const httpServer = createServer(app);

  const rooms = options.rooms ?? new RoomManager(options.roomOptions);

  /**
   * Win Probability engine. One instance per server: it holds no game state,
   * only per-room version counters and the last private result per player.
   */
  const probability =
    options.probability ??
    (config.probabilityEnabled
      ? new ProbabilityEngine({
          simulations: config.probabilitySimulations,
          alpha: config.probabilityAlpha,
        })
      : null);

  // Supports one origin, a comma-separated list, or prefix wildcards.
  const corsOrigin = parseCorsOrigin();

  const io = new SocketServer(httpServer, {
    cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
    pingInterval: config.pingIntervalMs,
    pingTimeout: config.pingTimeoutMs,
    // Allows the Arena preview proxy and any hosted origin to connect.
    allowRequest: (_req, callback) => callback(null, true),
  });

  app.use(cors({ origin: corsOrigin }));
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptime: Math.round(process.uptime()),
      rooms: rooms.store.size,
      sockets: io.engine?.clientsCount ?? 0,
      // Aggregates only: counts, timings and pool state. Never per-player values.
      probability: probability ? probability.snapshotStats() : { enabled: false },
      timestamp: new Date().toISOString(),
    });
  });

  app.get('/api/config', (_req, res) => {
    res.json({
      predefinedTargets: [...PREDEFINED_TARGETS],
      minPlayers: MIN_PLAYERS,
      maxSelection: MAX_SELECTION,
      disconnectionPolicy: DISCONNECTION_POLICY,
      probabilityEnabled: Boolean(probability),
      probabilitySimulations: probability ? probability.simulations : 0,
      roomInactivityMs: config.roomInactivityMs,
      // Echoed (not secret) so a misconfigured deploy is diagnosable.
      corsOrigin: typeof corsOrigin === 'function' ? 'custom-list' : corsOrigin,
      servesFrontend: existsSync(config.clientDist),
    });
  });

  /** Read-only room peek so a joiner can confirm a code before entering a name. */
  app.get('/api/rooms/:code', (req, res) => {
    const room = rooms.store.get(String(req.params.code ?? '').trim().toUpperCase());
    if (!room) return res.status(404).json({ error: 'Room not found.' });
    return res.json({
      roomCode: room.code,
      playerCount: room.game.players.length,
      connectedCount: rooms.connectedCount(room),
      status: room.game.status,
      targetNumber: room.game.targetNumber,
    });
  });

  // Serve the built frontend when it exists (single-service deployment).
  if (existsSync(config.clientDist)) {
    app.use(express.static(config.clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/socket.io')) return next();
      return res.sendFile(path.join(config.clientDist, 'index.html'));
    });
  }

  registerSocketHandlers(io, rooms, { probability });

  return { app, httpServer, io, rooms };
}

export { config };
