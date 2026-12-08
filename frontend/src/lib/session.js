/**
 * Room-session persistence.
 *
 * The server issues { roomCode, playerId, sessionToken } when a player creates
 * or joins a room. Storing that triple is what makes reconnection work after a
 * reload or a network drop: the token is the proof of seat ownership, and the
 * server restores score, turn and history from its own state.
 *
 * Nothing else is persisted — no scores, no names beyond what is needed to
 * prefill the input, and nothing is ever sent to a third party.
 */

const KEY = 'numclash:session:v1';

export function loadSession() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed?.roomCode || !parsed?.playerId || !parsed?.sessionToken) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    localStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    /* storage disabled (private mode / sandboxed iframe) — reconnection
       after a reload won't be possible, but live play still works. */
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* no-op */
  }
}

/** Remember the last display name for convenience. */
const NAME_KEY = 'numclash:name';

export function loadName() {
  try {
    return localStorage.getItem(NAME_KEY) ?? '';
  } catch {
    return '';
  }
}

export function saveName(name) {
  try {
    if (name) localStorage.setItem(NAME_KEY, name);
  } catch {
    /* no-op */
  }
}
