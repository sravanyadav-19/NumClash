import { io } from 'socket.io-client';

let socket = null;

/**
 * One shared Socket.IO connection for the whole app.
 *
 * Two deployment shapes are supported:
 *
 *  1. Same origin (default, single service)
 *     No VITE_SERVER_URL is set, so the socket connects to the page's own
 *     origin. In dev Vite proxies `/socket.io` to the backend; in production
 *     the backend serves the built frontend itself.
 *
 *  2. Split deploy (frontend on Netlify/Vercel, backend on Render/Railway)
 *     Set VITE_SERVER_URL at build time, e.g.
 *         VITE_SERVER_URL=https://numclash-api.onrender.com
 *     and the socket connects there directly. Remember to set CORS_ORIGIN on
 *     the backend to your frontend's URL.
 */
// Trailing slashes are stripped: `https://api.example.com/` and
// `https://api.example.com` must behave identically (a very easy copy-paste
// mistake that would otherwise produce a broken socket URL).
const SERVER_URL =
  import.meta.env.VITE_SERVER_URL?.trim().replace(/\/+$/, '') || undefined;

export function getSocket() {
  if (socket) return socket;

  const options = {
    path: '/socket.io',
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 600,
    reconnectionDelayMax: 5000,
    randomizationFactor: 0.4,
    timeout: 10000,
    autoConnect: true,
  };

  socket = SERVER_URL ? io(SERVER_URL, options) : io(options);

  return socket;
}

export function disconnectSocket() {
  if (!socket) return;
  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
}

/** True when the app is configured to talk to a separate backend origin. */
export const isSplitDeploy = Boolean(SERVER_URL);

/** The resolved backend origin, for display in diagnostics. */
export const serverOrigin = SERVER_URL ?? (typeof window !== 'undefined' ? window.location.origin : '');
