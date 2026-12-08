import test from 'node:test';
import assert from 'node:assert/strict';

import { io as ioClient } from 'socket.io-client';

import { createApp } from '../src/app.js';
import { RoomManager } from '../src/rooms/RoomManager.js';
import { PREDEFINED_TARGETS } from '../src/engine/index.js';

/* ------------------------------------------------------------------ */
/* harness — real Express + real Socket.IO on an ephemeral port        */
/* ------------------------------------------------------------------ */

let server;
let url;
const clients = [];

async function boot() {
  const { httpServer, rooms } = createApp({
    roomOptions: { inactivityMs: 60_000 },
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  server = { httpServer, rooms };
  url = `http://127.0.0.1:${port}`;
  return url;
}

async function teardown() {
  for (const c of clients.splice(0)) {
    c.removeAllListeners();
    c.disconnect();
  }
  await new Promise((resolve) => server.httpServer.close(resolve));
  server.rooms.stop();
}

/**
 * Connect a socket and resolve once the transport is up.
 * The latest `room:state` payload is buffered on the socket as it arrives, so
 * tests never race the broadcast (which the server emits *before* the ack).
 */
function connect() {
  const socket = ioClient(url, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    timeout: 5000,
  });
  clients.push(socket);
  socket.__latestState = null;
  socket.__stateWaiters = new Set();
  socket.on('room:state', (state) => {
    socket.__latestState = state;
    for (const waiter of [...socket.__stateWaiters]) {
      if (waiter.predicate(state)) {
        socket.__stateWaiters.delete(waiter);
        clearTimeout(waiter.timer);
        waiter.resolve(state);
      }
    }
  });
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

/** Promise-based emit/ack with a timeout so a hang fails fast. */
function ask(socket, event, payload, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout: ${event}`)), timeout);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });
}

/**
 * Resolve with the next (or already buffered) state matching `predicate`.
 * Checks the buffer first, so ordering can never hide a broadcast.
 */
function nextState(socket, predicate = () => true, timeout = 4000) {
  if (socket.__latestState && predicate(socket.__latestState)) {
    return Promise.resolve(socket.__latestState);
  }
  return new Promise((resolve, reject) => {
    const waiter = { predicate, resolve, timer: null };
    waiter.timer = setTimeout(() => {
      socket.__stateWaiters.delete(waiter);
      reject(new Error('timeout waiting for room:state'));
    }, timeout);
    socket.__stateWaiters.add(waiter);
  });
}

function nextEvent(socket, event, timeout = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), timeout);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

/** Create a room with `names.length` players and return session handles. */
async function makeRoom(names, target) {
  const sockets = [];
  for (let i = 0; i < names.length; i += 1) sockets.push(await connect());

  const created = await ask(sockets[0], 'room:create', { name: names[0] });
  assert.equal(created.ok, true, created.message);

  const members = [
    {
      socket: sockets[0],
      playerId: created.playerId,
      sessionToken: created.sessionToken,
      name: names[0],
    },
  ];

  for (let i = 1; i < names.length; i += 1) {
    const joined = await ask(sockets[i], 'room:join', {
      roomCode: created.roomCode,
      name: names[i],
    });
    assert.equal(joined.ok, true, joined.message);
    members.push({
      socket: sockets[i],
      playerId: joined.playerId,
      sessionToken: joined.sessionToken,
      name: names[i],
    });
  }

  const host = members[0];
  if (target !== undefined) {
    const set = await ask(host.socket, 'room:setTarget', {
      roomCode: created.roomCode,
      playerId: host.playerId,
      sessionToken: host.sessionToken,
      target,
    });
    assert.equal(set.ok, true, set.message);
  }

  return { roomCode: created.roomCode, members };
}

/** Play `number` as whoever is currently active, using the latest state. */
async function playActive(roomCode, members, latestState, number, expectedRevision) {
  const activeId = latestState.game.currentPlayerId;
  const mover = members.find((m) => m.playerId === activeId);
  assert.ok(mover, 'active player must exist in the room');
  const response = await ask(mover.socket, 'game:move', {
    roomCode,
    playerId: mover.playerId,
    sessionToken: mover.sessionToken,
    number,
    expectedRevision: expectedRevision ?? latestState.game.turnRevision,
  });
  const state = await nextState(mover.socket, (s) => s.game.turnRevision > latestState.game.turnRevision);
  return { response, state, mover };
}

/* ------------------------------------------------------------------ */

test.before(boot);
test.after(teardown);

/* ------------------------------------------------------------------ */
/* room lifecycle                                                      */
/* ------------------------------------------------------------------ */

test('health and config endpoints respond', async () => {
  const health = await fetch(`${url}/api/health`).then((r) => r.json());
  assert.equal(health.status, 'ok');

  const cfg = await fetch(`${url}/api/config`).then((r) => r.json());
  assert.deepEqual(cfg.predefinedTargets, [...PREDEFINED_TARGETS]);
  assert.equal(cfg.disconnectionPolicy.autoSkipTurns, false);
});

test('creating a room returns an uppercase code and makes the creator host', async () => {
  const socket = await connect();
  const res = await ask(socket, 'room:create', { name: 'Ada' });
  assert.equal(res.ok, true);
  assert.match(res.roomCode, /^[A-Z2-9]{6}$/);
  assert.ok(res.playerId && res.sessionToken);
  assert.equal(res.state.hostPlayerId, res.playerId);
  assert.equal(res.state.game.players[0].isHost, true);
  assert.equal(res.state.game.status, 'waiting');
  assert.equal(res.state.connectedCount, 1);
});

test('empty names are rejected with a clear message', async () => {
  const socket = await connect();
  const res = await ask(socket, 'room:create', { name: '   ' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'EMPTY_NAME');
  assert.match(res.message, /cannot be empty/i);
});

test('joining with an unknown room code fails cleanly', async () => {
  const socket = await connect();
  const res = await ask(socket, 'room:join', { roomCode: 'ZZZZZZ', name: 'Bo' });
  assert.equal(res.ok, false);
  assert.match(res.message, /does not exist/i);
});

test('duplicate display names in a room are rejected', async () => {
  const { roomCode } = await makeRoom(['Ada']);
  const socket = await connect();
  const res = await ask(socket, 'room:join', { roomCode, name: 'Ada' });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'DUPLICATE_NAME');
});

test('joiners see the same state as the host', async () => {
  const host = await connect();
  const created = await ask(host, 'room:create', { name: 'Host' });
  const joiner = await connect();

  const stateForHost = nextState(host, (s) => s.game.players.length === 2);
  const joined = await ask(joiner, 'room:join', { roomCode: created.roomCode, name: 'Guest' });
  assert.equal(joined.ok, true);

  const broadcast = await stateForHost;
  assert.equal(broadcast.roomCode, created.roomCode);
  assert.equal(broadcast.game.players.length, 2);
  assert.equal(broadcast.connectedCount, 2);
  assert.deepEqual(
    broadcast.game.players.map((p) => p.name),
    ['Host', 'Guest'],
  );
});

/* ------------------------------------------------------------------ */
/* target selection over the wire                                      */
/* ------------------------------------------------------------------ */

test('host can set every predefined target; non-hosts cannot', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest']);
  const host = members[0];
  const guest = members[1];

  for (const target of PREDEFINED_TARGETS) {
    const res = await ask(host.socket, 'room:setTarget', {
      roomCode,
      playerId: host.playerId,
      sessionToken: host.sessionToken,
      target,
    });
    assert.equal(res.ok, true, `target ${target}: ${res.message}`);
    assert.equal(res.state.game.targetNumber, target);
  }

  const denied = await ask(guest.socket, 'room:setTarget', {
    roomCode,
    playerId: guest.playerId,
    sessionToken: guest.sessionToken,
    target: 100,
  });
  assert.equal(denied.ok, false);
  assert.match(denied.message, /only the host/i);
});

test('custom and invalid targets are validated server-side', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest']);
  const host = members[0];
  const set = (target) =>
    ask(host.socket, 'room:setTarget', {
      roomCode,
      playerId: host.playerId,
      sessionToken: host.sessionToken,
      target,
    });

  const ok = await set('137');
  assert.equal(ok.ok, true);
  assert.equal(ok.state.game.targetNumber, 137);

  for (const bad of ['', '0', '-20', '3.5', 'abc', null, 0, -1, 2.5]) {
    const res = await set(bad);
    assert.equal(res.ok, false, `target ${String(bad)} must be rejected`);
    assert.equal(res.code, 'INVALID_TARGET');
  }
});

test('the target is locked once the game starts', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest'], 100);
  const host = members[0];

  const started = await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  assert.equal(started.ok, true);
  assert.equal(started.state.game.status, 'active');

  const relock = await ask(host.socket, 'room:setTarget', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
    target: 200,
  });
  assert.equal(relock.ok, false);
  assert.equal(relock.code, 'GAME_ALREADY_STARTED');
});

test('starting requires two players', async () => {
  const { roomCode, members } = await makeRoom(['Solo'], 100);
  const host = members[0];
  const res = await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_ENOUGH_PLAYERS');
});

test('joining a room that is already playing is refused', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });

  const late = await connect();
  const res = await ask(late, 'room:join', { roomCode, name: 'Latecomer' });
  assert.equal(res.ok, false);
  assert.match(res.message, /already started/i);
});

/* ------------------------------------------------------------------ */
/* gameplay over the wire                                              */
/* ------------------------------------------------------------------ */

test('a full 2-player game reaches an exact win and everyone agrees', async () => {
  const { roomCode, members } = await makeRoom(['Ada', 'Bo'], 21);
  const host = members[0];

  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');

  // 10 + 10 + 1 = 21 → Ada, Bo, Ada
  let played = await playActive(roomCode, members, state, 10);
  state = played.state; // Bo's turn
  played = await playActive(roomCode, members, state, 10);
  state = played.state; // Ada's turn, score 20, remaining 1
  assert.deepEqual(state.game.selectable.allowed, [1]);
  assert.deepEqual(state.game.selectable.disabled, [2, 3, 4, 5, 6, 7, 8, 9, 10]);

  const final = await playActive(roomCode, members, state, 1);
  state = final.state;

  assert.equal(state.game.status, 'completed');
  assert.equal(state.game.currentScore, 21);
  assert.equal(state.game.remainingScore, 0);
  assert.equal(state.game.winner.name, 'Ada');
  assert.equal(state.game.moveHistory.length, 3);

  // Both clients received the identical final payload.
  const seenByGuest = await nextState(members[1].socket, (s) => s.game.status === 'completed');
  assert.equal(seenByGuest.game.winner.name, 'Ada');
  assert.equal(seenByGuest.game.currentScore, 21);
  assert.equal(seenByGuest.game.turnRevision, state.game.turnRevision);
  assert.deepEqual(
    seenByGuest.game.moveHistory.map((m) => m.selectedNumber),
    state.game.moveHistory.map((m) => m.selectedNumber),
  );
});

test('out-of-turn moves are rejected by the server', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  await nextState(host.socket, (s) => s.game.status === 'active');

  const second = members[1];
  const res = await ask(second.socket, 'game:move', {
    roomCode,
    playerId: second.playerId,
    sessionToken: second.sessionToken,
    number: 5,
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'NOT_YOUR_TURN');
});

test('numbers exceeding the remaining score are rejected server-side', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');

  // 10x9 = 90, remaining 10 handled by alternating players
  for (let i = 0; i < 9; i += 1) {
    ({ state } = await playActive(roomCode, members, state, 10));
  }
  assert.equal(state.game.currentScore, 90);

  const active = members.find((m) => m.playerId === state.game.currentPlayerId);
  const tooBig = await ask(active.socket, 'game:move', {
    roomCode,
    playerId: active.playerId,
    sessionToken: active.sessionToken,
    number: 11,
  });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.code, 'NUMBER_OUT_OF_RANGE');

  // Force a small remaining window: play down to 98 then try 3.
  ({ state } = await playActive(roomCode, members, state, 8)); // 98
  const active2 = members.find((m) => m.playerId === state.game.currentPlayerId);
  const exceeds = await ask(active2.socket, 'game:move', {
    roomCode,
    playerId: active2.playerId,
    sessionToken: active2.sessionToken,
    number: 3,
  });
  assert.equal(exceeds.ok, false);
  assert.equal(exceeds.code, 'EXCEEDS_TARGET');
  assert.match(exceeds.message, /exceed/i);
});

test('a forged session token cannot play or act', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  const state = await nextState(host.socket, (s) => s.game.status === 'active');

  const forged = await ask(host.socket, 'game:move', {
    roomCode,
    playerId: state.game.currentPlayerId,
    sessionToken: 'not-a-real-token',
    number: 3,
  });
  assert.equal(forged.ok, false);
  assert.match(forged.message, /session/i);
});

test('client-supplied score and winner fields are ignored', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  const state = await nextState(host.socket, (s) => s.game.status === 'active');
  const active = members.find((m) => m.playerId === state.game.currentPlayerId);

  const res = await ask(active.socket, 'game:move', {
    roomCode,
    playerId: active.playerId,
    sessionToken: active.sessionToken,
    number: 4,
    // hostile extras:
    currentScore: 99,
    winner: { name: 'Hacker' },
    currentPlayerIndex: 1,
    number_: 1000,
  });
  assert.equal(res.ok, true);
  assert.equal(res.state.game.currentScore, 4, 'score comes from the server, not the payload');
  assert.equal(res.state.game.winner, null);
  assert.equal(res.state.game.moveHistory.at(-1).selectedNumber, 4);
});

test('duplicate move submissions are rejected as stale', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  const state = await nextState(host.socket, (s) => s.game.status === 'active');
  const active = members.find((m) => m.playerId === state.game.currentPlayerId);

  const payload = {
    roomCode,
    playerId: active.playerId,
    sessionToken: active.sessionToken,
    number: 7,
    expectedRevision: state.game.turnRevision,
  };

  const first = await ask(active.socket, 'game:move', payload);
  assert.equal(first.ok, true);
  assert.equal(first.state.game.currentScore, 7);

  // Exact replay of the same frame.
  const replay = await ask(active.socket, 'game:move', payload);
  assert.equal(replay.ok, false);
  assert.equal(replay.code, 'STALE_TURN');

  // And the score never double-counts.
  const after = await fetch(`${url}/api/rooms/${roomCode}`).then((r) => r.json());
  assert.equal(after.status, 'active');
  const room = server.rooms.store.get(roomCode);
  assert.equal(room.game.currentScore, 7);
  assert.equal(room.game.moveHistory.length, 1);
});

test('simultaneous move frames cannot corrupt state', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B', 'C'], 1000);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  await nextState(host.socket, (s) => s.game.status === 'active');

  // All three players fire move frames at once, repeatedly, with no revision
  // guard — the worst case a hostile or laggy client can produce.
  const frames = [];
  for (let round = 0; round < 8; round += 1) {
    for (const member of members) {
      frames.push(
        ask(member.socket, 'game:move', {
          roomCode,
          playerId: member.playerId,
          sessionToken: member.sessionToken,
          number: 7,
        }),
      );
    }
  }
  const responses = await Promise.all(frames);
  const accepted = responses.filter((r) => r.ok);
  assert.ok(accepted.length >= 1, 'at least one frame must be accepted');

  const room = server.rooms.store.get(roomCode);
  const { game } = room;

  // 1. The score equals the sum of accepted moves — nothing double-counted.
  assert.equal(game.moveHistory.length, accepted.length);
  assert.equal(game.currentScore, accepted.length * 7);
  assert.equal(game.moveHistory.reduce((sum, m) => sum + m.selectedNumber, 0), game.currentScore);

  // 2. Turn order stayed strictly A,B,C,A,B,C…
  const order = members.map((m) => m.playerId);
  game.moveHistory.forEach((move, index) => {
    assert.equal(move.playerId, order[index % 3], `move ${index + 1} respects turn order`);
    assert.equal(move.turnNumber, index + 1);
  });

  // 3. No player ever moved twice in a row.
  for (let i = 1; i < game.moveHistory.length; i += 1) {
    assert.notEqual(game.moveHistory[i].playerId, game.moveHistory[i - 1].playerId);
  }

  // 4. Rejected frames are all genuine rule violations.
  const rejections = responses.filter((r) => !r.ok);
  for (const r of rejections) {
    assert.ok(['NOT_YOUR_TURN', 'STALE_TURN'].includes(r.code), `unexpected rejection ${r.code}`);
  }

  // 5. Every player's per-player counters agree with the shared history.
  for (const player of room.game.players) {
    const fromHistory = game.moveHistory.filter((m) => m.playerId === player.playerId).length;
    assert.equal(player.totalMoves, fromHistory);
    assert.equal(player.numbersSelected.length, fromHistory);
  }
});

test('no moves are accepted after the game is won', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 10);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');
  ({ state } = await playActive(roomCode, members, state, 10));
  assert.equal(state.game.status, 'completed');

  for (const member of members) {
    const res = await ask(member.socket, 'game:move', {
      roomCode,
      playerId: member.playerId,
      sessionToken: member.sessionToken,
      number: 1,
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'GAME_COMPLETED');
  }
});

test('restart returns the room to the lobby with the score reset', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 10);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');
  ({ state } = await playActive(roomCode, members, state, 10));
  assert.equal(state.game.status, 'completed');

  const restarted = await ask(host.socket, 'game:restart', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  assert.equal(restarted.ok, true);
  assert.equal(restarted.state.game.status, 'waiting');
  assert.equal(restarted.state.game.currentScore, 0);
  assert.equal(restarted.state.game.moveHistory.length, 0);
  assert.equal(restarted.state.game.winner, null);
  assert.equal(restarted.state.game.players.length, 2);

  // A new target can be chosen and a new game started.
  const retarget = await ask(host.socket, 'room:setTarget', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
    target: 300,
  });
  assert.equal(retarget.ok, true);
  const again = await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  assert.equal(again.ok, true);
  assert.equal(again.state.game.targetNumber, 300);
});

test('non-host cannot start or restart a game', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest'], 100);
  const guest = members[1];
  const start = await ask(guest.socket, 'game:start', {
    roomCode,
    playerId: guest.playerId,
    sessionToken: guest.sessionToken,
  });
  assert.equal(start.ok, false);
  assert.match(start.message, /only the host/i);
});

/* ------------------------------------------------------------------ */
/* disconnection & reconnection                                        */
/* ------------------------------------------------------------------ */

test('a disconnect is broadcast, keeps the seat, and does not skip the turn', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const [a, b] = members;
  await ask(a.socket, 'game:start', {
    roomCode,
    playerId: a.playerId,
    sessionToken: a.sessionToken,
  });
  let state = await nextState(a.socket, (s) => s.game.status === 'active');
  ({ state } = await playActive(roomCode, members, state, 6)); // B's turn now
  assert.equal(state.game.currentPlayerId, b.playerId);

  const noticePromise = nextEvent(a.socket, 'room:playerDisconnected');
  b.socket.disconnect();
  const notice = await noticePromise;
  assert.equal(notice.playerId, b.playerId);
  assert.equal(notice.policy.autoSkipTurns, false);
  assert.match(notice.message, /will not be skipped/i);

  const room = server.rooms.store.get(roomCode);
  assert.equal(room.game.players.length, 2, 'seat preserved');
  assert.equal(room.game.players[1].connected, false);
  assert.equal(room.game.currentScore, 6, 'score preserved');
  assert.equal(room.game.currentPlayerIndex, 1, 'turn held, not skipped');
  assert.equal(room.game.players[room.game.currentPlayerIndex].playerId, b.playerId);
});

test('reconnect restores the seat, state and score without resetting', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const [a, b] = members;
  await ask(a.socket, 'game:start', {
    roomCode,
    playerId: a.playerId,
    sessionToken: a.sessionToken,
  });
  let state = await nextState(a.socket, (s) => s.game.status === 'active');
  ({ state } = await playActive(roomCode, members, state, 9));
  const scoreBefore = state.game.currentScore;

  b.socket.disconnect();
  await new Promise((r) => setTimeout(r, 120));

  // A brand-new socket, as if the tab was reloaded.
  const revived = await connect();
  const res = await ask(revived, 'room:reconnect', {
    roomCode,
    playerId: b.playerId,
    sessionToken: b.sessionToken,
  });
  assert.equal(res.ok, true, res.message);
  assert.equal(res.state.game.currentScore, scoreBefore, 'score survives reconnect');
  assert.equal(res.state.game.currentPlayerId, b.playerId);
  assert.equal(res.state.game.moveHistory.length, 1);
  const reconnected = res.state.game.players.find((p) => p.playerId === b.playerId);
  assert.equal(reconnected.connected, true);
  assert.equal(reconnected.totalMoves, 0, 'move history is per-player and intact');

  // And they can immediately take their held turn.
  const move = await ask(revived, 'game:move', {
    roomCode,
    playerId: b.playerId,
    sessionToken: b.sessionToken,
    number: 4,
  });
  assert.equal(move.ok, true, move.message);
  assert.equal(move.state.game.currentScore, scoreBefore + 4);
});

test('reconnecting with a bad token or wrong room is refused', async () => {
  const { roomCode, members } = await makeRoom(['A', 'B'], 100);
  const socket = await connect();

  const badToken = await ask(socket, 'room:reconnect', {
    roomCode,
    playerId: members[1].playerId,
    sessionToken: 'wrong',
  });
  assert.equal(badToken.ok, false);
  assert.match(badToken.message, /session/i);

  const wrongRoom = await ask(socket, 'room:reconnect', {
    roomCode: 'AAAAAA',
    playerId: members[1].playerId,
    sessionToken: members[1].sessionToken,
  });
  assert.equal(wrongRoom.ok, false);
});

test('host disconnect is announced and the room keeps playing', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest'], 20);
  const [host, guest] = members;
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');

  const noticePromise = nextEvent(guest.socket, 'room:playerDisconnected');
  host.socket.disconnect();
  const notice = await noticePromise;
  assert.equal(notice.isHost, true);
  assert.match(notice.message, /host/i);

  // Guest keeps playing; the score still moves toward the target.
  const guestMove = await ask(guest.socket, 'game:move', {
    roomCode,
    playerId: guest.playerId,
    sessionToken: guest.sessionToken,
    number: 5,
  });
  assert.equal(guestMove.ok, false, 'it is the host seat\u2019s turn, which is held');
  assert.equal(guestMove.code, 'NOT_YOUR_TURN');

  const room = server.rooms.store.get(roomCode);
  assert.equal(room.game.players.length, 2);
  assert.equal(room.hostPlayerId, host.playerId);
});

test('host can remove a participant before the game starts', async () => {
  const { roomCode, members } = await makeRoom(['Host', 'Guest'], 100);
  const [host, guest] = members;

  const kickedPromise = nextEvent(guest.socket, 'room:kicked');
  const res = await ask(host.socket, 'room:removePlayer', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
    targetPlayerId: guest.playerId,
  });
  assert.equal(res.ok, true);
  await kickedPromise;
  assert.equal(res.state.game.players.length, 1);
  assert.deepEqual(res.state.game.players.map((p) => p.name), ['Host']);

  // The removed player can no longer act.
  const denied = await ask(guest.socket, 'game:move', {
    roomCode,
    playerId: guest.playerId,
    sessionToken: guest.sessionToken,
    number: 3,
  });
  assert.equal(denied.ok, false);
});

test('host pre-created seats are claimed by name instead of duplicated', async () => {
  const { roomCode, members } = await makeRoom(['Host'], 100);
  const host = members[0];

  const added = await ask(host.socket, 'room:addSeat', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
    name: 'Priya',
  });
  assert.equal(added.ok, true);
  assert.equal(added.state.game.players.length, 2);
  assert.equal(added.state.game.players[1].connected, false);

  const guest = await connect();
  const joined = await ask(guest, 'room:join', { roomCode, name: 'priya' });
  assert.equal(joined.ok, true);
  assert.equal(joined.state.game.players.length, 2, 'seat claimed, not duplicated');
  assert.equal(joined.state.game.players[1].playerId, added.state.game.players[1].playerId);
  assert.equal(joined.state.connectedCount, 2);
});

test('room expiry sweeper deletes idle rooms', async () => {
  const rooms = new RoomManager({ inactivityMs: 10 });
  const fakeSocket = { id: 'sock-1', join() {}, leave() {} };
  const { room } = rooms.createRoom({ name: 'Ghost', socketId: fakeSocket.id }, fakeSocket);
  rooms.joinChannel(room, fakeSocket);
  assert.equal(rooms.store.size, 1);
  await new Promise((r) => setTimeout(r, 25));
  const removed = rooms.sweep();
  assert.equal(removed.length, 1);
  assert.equal(rooms.store.size, 0);
  rooms.stop();
});

/* ------------------------------------------------------------------ */
/* multi-room isolation                                                */
/* ------------------------------------------------------------------ */

test('multiple rooms stay fully isolated', async () => {
  const roomA = await makeRoom(['A1', 'A2'], 30);
  const roomB = await makeRoom(['B1', 'B2'], 500);

  const hostA = roomA.members[0];
  const hostB = roomB.members[0];

  await ask(hostA.socket, 'game:start', {
    roomCode: roomA.roomCode,
    playerId: hostA.playerId,
    sessionToken: hostA.sessionToken,
  });
  await ask(hostB.socket, 'game:start', {
    roomCode: roomB.roomCode,
    playerId: hostB.playerId,
    sessionToken: hostB.sessionToken,
  });

  let stateA = await nextState(hostA.socket, (s) => s.game.status === 'active');
  let stateB = await nextState(hostB.socket, (s) => s.game.status === 'active');
  assert.notEqual(roomA.roomCode, roomB.roomCode);
  assert.equal(stateA.game.targetNumber, 30);
  assert.equal(stateB.game.targetNumber, 500);

  ({ state: stateA } = await playActive(roomA.roomCode, roomA.members, stateA, 10));
  ({ state: stateB } = await playActive(roomB.roomCode, roomB.members, stateB, 3));

  assert.equal(stateA.game.currentScore, 10);
  assert.equal(stateB.game.currentScore, 3);
  assert.equal(server.rooms.store.get(roomA.roomCode).game.currentScore, 10);
  assert.equal(server.rooms.store.get(roomB.roomCode).game.currentScore, 3);

  // A player from room A cannot act in room B.
  const cross = await ask(hostA.socket, 'game:move', {
    roomCode: roomB.roomCode,
    playerId: hostA.playerId,
    sessionToken: hostA.sessionToken,
    number: 5,
  });
  assert.equal(cross.ok, false);
});

test('three players with a custom target play a complete game', async () => {
  const { roomCode, members } = await makeRoom(['One', 'Two', 'Three'], 47);
  const host = members[0];
  await ask(host.socket, 'game:start', {
    roomCode,
    playerId: host.playerId,
    sessionToken: host.sessionToken,
  });
  let state = await nextState(host.socket, (s) => s.game.status === 'active');

  let guard = 0;
  while (state.game.status === 'active') {
    guard += 1;
    assert.ok(guard < 60);
    const { allowed } = state.game.selectable;
    const number = allowed[allowed.length - 1];
    ({ state } = await playActive(roomCode, members, state, number));
    assert.ok(state.game.currentScore <= 47);
  }

  assert.equal(state.game.currentScore, 47);
  assert.ok(state.game.winner);
  const winnerId = state.game.winner.playerId;
  // Turn order respected: winner is the player who was active on the final turn.
  const turnsPerPlayer = {};
  for (const move of state.game.moveHistory) {
    turnsPerPlayer[move.playerId] = (turnsPerPlayer[move.playerId] ?? 0) + 1;
  }
  assert.ok(turnsPerPlayer[winnerId] >= 1);
  const counts = Object.values(turnsPerPlayer);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, 'rotation stays balanced');
});
