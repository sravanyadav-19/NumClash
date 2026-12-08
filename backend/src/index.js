import { existsSync } from 'node:fs';

// Must be first: populates process.env from backend/.env before config reads it.
import './env.js';
import { createApp, config } from './app.js';

const { httpServer, rooms } = createApp();

httpServer.listen(config.port, config.host, () => {
  // eslint-disable-next-line no-console
  console.log(`▲ NumClash server listening on http://${config.host}:${config.port}`);
  // eslint-disable-next-line no-console
  console.log(`  room inactivity timeout: ${Math.round(config.roomInactivityMs / 1000)}s`);
  // eslint-disable-next-line no-console
  console.log(
    existsSync(config.clientDist)
      ? '  serving built frontend from ../frontend/dist'
      : '  no built frontend found — API + sockets only (frontend hosted separately)',
  );
});

const shutdown = (signal) => {
  // eslint-disable-next-line no-console
  console.log(`\n${signal} received — closing server.`);
  rooms.stop();
  httpServer.close(() => process.exit(0));
  setTimeout(() => process.exit(1), 5000).unref();
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
