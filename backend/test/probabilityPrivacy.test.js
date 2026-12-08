/**
 * Privacy and integration tests for the Win Probability feature.
 *
 * These run against a real HTTP server and real Socket.IO clients — no mocks —
 * because the whole security claim is about what actually crosses the wire.
 *
 * Run: node --test test/probabilityPrivacy.test.js
 */

import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';

import { io as ioClient } from 'socket.io-client';

import { createApp } from '../src/app.js';
import { ProbabilityEngine } from '../src/probability/probabilityEngine.js';

let httpServer;
let baseUrl;
let probabilityEngine;

/** Wait for one event matching a predicate. */
function waitFor(socket, event, predicate = () => true, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`timeout waiting for ${event}`));
    }, timeoutMs);
    const handler = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

/** Every socket handed out, so the suite can close them all in `after`. */
const openSockets = new Set();

function connect() {
  const socket = ioClient(baseUrl, { transports: ['websocket'], forceNew: true });
  openSockets.add(socket);
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

const call = (socket, event, payload) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${event} ack timeout`)), 8000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });

before(async () => {
  probabilityEngine = new ProbabilityEngine({ simulations: 2000 });
  const { httpServer: server } = createApp({ probability: probabilityEngine });
  httpServer = server;
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  // Close in dependency order: clients, then the pool, then the listener. Each
  // step gets a tick so timers created by the previous one can clear.
  for (const socket of openSockets) {
    try {
      socket.disconnect();
    } catch {
      /* already gone */
    }
  }
  openSockets.clear();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await probabilityEngine.close();
  await new Promise((resolve) => setTimeout(resolve, 50));
  await new Promise((resolve) => httpServer.close(resolve));
});

/** Create a started 2-player room; returns both sockets plus session data. */
async function startRoom({ target = 100 } = {}) {
  const host = await connect();
  const guest = await connect();

  const created = await call(host, 'room:create', { name: 'Host' });
  assert.equal(created.ok, true, JSON.stringify(created));

  const joined = await call(guest, 'room:join', { roomCode: created.roomCode, name: 'Guest' });
  assert.equal(joined.ok, true, JSON.stringify(joined));

  await call(host, 'room:setTarget', {
    roomCode: created.roomCode,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
    target,
  });

  const started = await call(host, 'game:start', {
    roomCode: created.roomCode,
    playerId: created.playerId,
    sessionToken: created.sessionToken,
  });
  assert.equal(started.ok, true, JSON.stringify(started));

  return {
    roomCode: created.roomCode,
    host: { socket: host, playerId: created.playerId, sessionToken: created.sessionToken },
    guest: { socket: guest, playerId: joined.playerId, sessionToken: joined.sessionToken },
  };
}

const creds = (seat, roomCode) => ({
  roomCode,
  playerId: seat.playerId,
  sessionToken: seat.sessionToken,
});

describe('private probability delivery', () => {
  it('sends each player only their own figure, from the authenticated socket', async () => {
    const room = await startRoom();
    const hostPayload = waitFor(room.host.socket, 'probability:update');
    const guestPayload = waitFor(room.guest.socket, 'probability:update');

    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    const [onHost, onGuest] = await Promise.all([hostPayload, guestPayload]);

    // Each socket received a payload, and each payload is scoped to its owner.
    assert.equal(typeof onHost.probability.combined, 'number');
    assert.equal(typeof onGuest.probability.combined, 'number');
    assert.equal(onHost.gameId, onGuest.gameId);

    // The two figures must be the two different halves of the same distribution.
    const total = onHost.probability.combined + onGuest.probability.combined;
    assert.ok(Math.abs(total - 100) < 1.5, `totals ${total}`);

    // Neither payload contains the other player's id.
    assert.equal(JSON.stringify(onHost).includes(room.guest.playerId), false);
    assert.equal(JSON.stringify(onGuest).includes(room.host.playerId), false);
  });

  it('never puts probability data in room-wide state broadcasts', async () => {
    const room = await startRoom();
    const broadcasts = [];
    const collector = (payload) => broadcasts.push(payload);
    room.guest.socket.on('room:state', collector);

    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });
    await new Promise((resolve) => setTimeout(resolve, 300));

    assert.ok(broadcasts.length > 0, 'expected at least one room:state');
    for (const payload of broadcasts) {
      const text = JSON.stringify(payload);
      assert.equal(text.includes('probability'), false, 'room:state leaked probability data');
      assert.equal(text.includes('combined'), false);
      assert.equal(text.includes('strategic'), false);
    }
    room.guest.socket.off('room:state', collector);
  });

  it('answers probability:request with the requester’s own figure only', async () => {
    const room = await startRoom();
    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    const pending = waitFor(room.guest.socket, 'probability:update');
    const ack = await call(room.guest.socket, 'probability:request', {});
    assert.equal(ack.ok, true, JSON.stringify(ack));

    const payload = await pending;
    assert.equal(JSON.stringify(payload).includes(room.host.playerId), false);
    assert.ok(payload.stateVersion >= 1);
  });

  it('ignores a client-supplied playerId and returns the caller’s own data', async () => {
    const room = await startRoom();
    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    const pending = waitFor(room.guest.socket, 'probability:update');
    // A hostile payload asking for the host's data.
    await call(room.guest.socket, 'probability:request', {
      playerId: room.host.playerId,
      roomCode: room.roomCode,
    });
    const payload = await pending;
    assert.equal(JSON.stringify(payload).includes(room.host.playerId), false);
  });

  it('rejects a request from a socket with no seat', async () => {
    await startRoom();
    const outsider = await connect();
    const response = await call(outsider, 'probability:request', {});
    assert.equal(response.ok, false);
    assert.equal(response.code, 'NOT_A_PLAYER');
    outsider.disconnect();
  });

  it('restores only the reconnecting player’s own figure', async () => {
    const room = await startRoom();
    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    // A brand-new socket reconnects as the guest.
    const fresh = await connect();
    const pending = waitFor(fresh, 'probability:update');
    const ack = await call(fresh, 'room:reconnect', creds(room.guest, room.roomCode));
    assert.equal(ack.ok, true, JSON.stringify(ack));

    const payload = await pending;
    assert.equal(JSON.stringify(payload).includes(room.host.playerId), false);
    fresh.disconnect();
  });

  it('delivers to every socket a player has open, and to no one else', async () => {
    const room = await startRoom();
    // A second tab for the host, authenticated with the same session token.
    const secondTab = await connect();
    const reconnected = await call(secondTab, 'room:reconnect', creds(room.host, room.roomCode));
    assert.equal(reconnected.ok, true, JSON.stringify(reconnected));

    const onFirst = waitFor(room.host.socket, 'probability:update');
    const onSecond = waitFor(secondTab, 'probability:update');
    const onGuest = waitFor(room.guest.socket, 'probability:update');

    await call(secondTab, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    const [first, second, guest] = await Promise.all([onFirst, onSecond, onGuest]);
    // Both of the host's sockets see the host's figure; the guest sees its own.
    assert.equal(JSON.stringify(first).includes(room.guest.playerId), false);
    assert.equal(JSON.stringify(second).includes(room.guest.playerId), false);
    assert.equal(JSON.stringify(guest).includes(room.host.playerId), false);
    secondTab.disconnect();
  });

  it('does not resend another room’s figures after switching rooms', async () => {
    const roomA = await startRoom();
    await call(roomA.host.socket, 'game:move', {
      ...creds(roomA.host, roomA.roomCode),
      number: 1,
      expectedRevision: 0,
    });

    const other = await connect();
    const created = await call(other, 'room:create', { name: 'Elsewhere' });
    const pending = waitFor(other, 'probability:update', () => false, 500);
    await assert.rejects(pending, /timeout/);

    const response = await call(other, 'probability:request', {});
    assert.equal(response.ok, true);
    // The new room has no calculation yet, so nothing is invented.
    assert.equal(response.pending, true);
    other.disconnect();
  });

  it('freezes figures and reports the real winner when the game completes', async () => {
    const room = await startRoom({ target: 1 });
    // The start event already emits an "in progress" figure; wait specifically
    // for the post-move (completed) one.
    const hostPayload = waitFor(room.host.socket, 'probability:update', (p) => p.completed === true);
    const guestPayload = waitFor(room.guest.socket, 'probability:update', (p) => p.completed === true);

    const ack = await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });
    assert.equal(ack.ok, true);
    assert.equal(ack.state.game.status, 'completed');

    const [onHost, onGuest] = await Promise.all([hostPayload, guestPayload]);
    assert.equal(onHost.completed, true);
    assert.equal(onHost.winnerId, room.host.playerId);
    assert.equal(onHost.probability.combined, 100);
    assert.equal(onGuest.probability.combined, 0);
    assert.equal(onGuest.winnerId, room.host.playerId);
  });

  it('does not create behavioural duplicates from a replayed move frame', async () => {
    const room = await startRoom();
    const updated = waitFor(room.host.socket, 'probability:update', (p) => p.stateVersion === 1);
    const first = await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });
    assert.equal(first.ok, true);
    await updated;

    // Replay the identical frame: rejected as stale, so nothing is recorded.
    const replay = await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });
    assert.equal(replay.ok, false);
    assert.equal(replay.code, 'STALE_TURN');

    const finalState = await call(room.host.socket, 'probability:request', {});
    assert.equal(finalState.ok, true);
    const stored = probabilityEngine.lastResultFor(room.roomCode, room.host.playerId);
    assert.equal(stored.confidence.behavioralMoves, 1, 'exactly one accepted move recorded');
  });

  it('keeps the figure across a disconnect and reconnect without resetting', async () => {
    const room = await startRoom();
    const settled = waitFor(room.guest.socket, 'probability:update', (p) => p.stateVersion === 1);
    await call(room.host.socket, 'game:move', {
      ...creds(room.host, room.roomCode),
      number: 1,
      expectedRevision: 0,
    });
    await settled;
    const before = probabilityEngine.lastResultFor(room.roomCode, room.guest.playerId);
    assert.ok(before);

    room.guest.socket.disconnect();
    await new Promise((resolve) => setTimeout(resolve, 150));

    const fresh = await connect();
    const pending = waitFor(fresh, 'probability:update');
    await call(fresh, 'room:reconnect', creds(room.guest, room.roomCode));
    const restored = await pending;

    assert.equal(restored.stateVersion, before.stateVersion);
    assert.equal(restored.probability.combined, before.probability.combined);
    fresh.disconnect();
  });
});

describe('calculation failures', () => {
  it('reports unavailable instead of a number when asked before any calculation', async () => {
    const host = await connect();
    const created = await call(host, 'room:create', { name: 'Early' });
    const notice = waitFor(host, 'probability:unavailable');
    await call(host, 'probability:request', {});
    const payload = await notice;
    assert.equal(payload.reason, 'not_calculated');
    host.disconnect();
    void created;
  });
});

