/**
 * Phase 5 sweep: target × player-count matrix over real Socket.IO connections,
 * plus multi-room concurrency. Complements online.test.js.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';

import { createApp } from '../src/app.js';
import { PREDEFINED_TARGETS } from '../src/engine/index.js';

let server;
let url;
const clients = [];

test.before(async () => {
  const { httpServer, rooms } = createApp({ roomOptions: { inactivityMs: 30_000 } });
  await new Promise((r) => httpServer.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${httpServer.address().port}`;
  server = { httpServer, rooms };
});

test.after(async () => {
  for (const c of clients.splice(0)) {
    c.removeAllListeners();
    c.disconnect();
  }
  await new Promise((r) => server.httpServer.close(r));
  server.rooms.stop();
});

function connect() {
  const socket = ioClient(url, { transports: ['websocket'], forceNew: true, reconnection: false });
  clients.push(socket);
  socket.__state = null;
  socket.on('room:state', (s) => {
    socket.__state = s;
  });
  return new Promise((resolve, reject) => {
    socket.once('connect', () => resolve(socket));
    socket.once('connect_error', reject);
  });
}

const ask = (socket, event, payload) =>
  new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout ${event}`)), 5000);
    socket.emit(event, payload, (response) => {
      clearTimeout(timer);
      resolve(response);
    });
  });

/** Build a started game with N players and the given target. */
async function startGame(playerCount, target) {
  const sockets = await Promise.all(
    Array.from({ length: playerCount }, () => connect()),
  );

  const created = await ask(sockets[0], 'room:create', { name: 'P1' });
  assert.equal(created.ok, true, created.message);

  const members = [
    { socket: sockets[0], playerId: created.playerId, sessionToken: created.sessionToken },
  ];
  for (let i = 1; i < playerCount; i += 1) {
    const joined = await ask(sockets[i], 'room:join', {
      roomCode: created.roomCode,
      name: `P${i + 1}`,
    });
    assert.equal(joined.ok, true, joined.message);
    members.push({
      socket: sockets[i],
      playerId: joined.playerId,
      sessionToken: joined.sessionToken,
    });
  }

  const setTarget = await ask(members[0].socket, 'room:setTarget', {
    roomCode: created.roomCode,
    playerId: members[0].playerId,
    sessionToken: members[0].sessionToken,
    target,
  });
  assert.equal(setTarget.ok, true, setTarget.message);

  const started = await ask(members[0].socket, 'game:start', {
    roomCode: created.roomCode,
    playerId: members[0].playerId,
    sessionToken: members[0].sessionToken,
  });
  assert.equal(started.ok, true, started.message);

  return { roomCode: created.roomCode, members, state: started.state };
}

/** Play to completion by always taking the largest legal number. */
async function playToEnd(roomCode, members, state) {
  let current = state;
  let guard = 0;
  while (current.game.status === 'active') {
    guard += 1;
    assert.ok(guard < 4000, 'game must terminate');
    const activeId = current.game.currentPlayerId;
    const member = members.find((m) => m.playerId === activeId);
    assert.ok(member, 'active player must be in the room');

    const { allowed } = current.game.selectable;
    assert.ok(allowed.length > 0, 'a legal move always exists');

    const response = await ask(member.socket, 'game:move', {
      roomCode,
      playerId: member.playerId,
      sessionToken: member.sessionToken,
      number: allowed[allowed.length - 1],
    });
    assert.equal(response.ok, true, response.message);
    current = response.state;
    assert.ok(current.game.currentScore <= current.game.targetNumber);
  }
  return current;
}

/* ------------------------------------------------------------------ */

test('every predefined target completes with 2 players', async () => {
  for (const target of PREDEFINED_TARGETS) {
    const { roomCode, members, state } = await startGame(2, target);
    const final = await playToEnd(roomCode, members, state);
    assert.equal(final.game.status, 'completed');
    assert.equal(final.game.currentScore, target);
    assert.equal(final.game.winner.finalScore, target);
    assert.deepEqual(
      final.game.moveHistory.reduce((s, m) => s + m.selectedNumber, 0),
      target,
      'history sums exactly to the target',
    );
  }
});

test('player counts 2 through 6 each play a full game', async () => {
  for (const count of [2, 3, 4, 5, 6]) {
    const { roomCode, members, state } = await startGame(count, 150);
    const final = await playToEnd(roomCode, members, state);

    assert.equal(final.game.players.length, count);
    assert.equal(final.game.currentScore, 150);
    assert.ok(final.game.winner);

    // Turn order is strictly round-robin across the whole history.
    const order = final.game.players.map((p) => p.playerId);
    final.game.moveHistory.forEach((move, index) => {
      assert.equal(move.playerId, order[index % count], `move ${index + 1} at count ${count}`);
    });

    // Per-player counters match the shared history.
    for (const player of final.game.players) {
      assert.equal(
        player.totalMoves,
        final.game.moveHistory.filter((m) => m.playerId === player.playerId).length,
      );
      assert.equal(player.numbersSelected.length, player.totalMoves);
    }
  }
});

test('custom targets that are not multiples of anything reasonable still work', async () => {
  for (const target of [1, 3, 7, 13, 41, 97, 137, 211]) {
    const { roomCode, members, state } = await startGame(3, target);
    const final = await playToEnd(roomCode, members, state);
    assert.equal(final.game.currentScore, target, `target ${target}`);
    assert.equal(final.game.remainingScore, 0);
  }
});

test('target of 1 is winnable on the very first move', async () => {
  const { roomCode, members, state } = await startGame(2, 1);
  assert.deepEqual(state.game.selectable.allowed, [1]);
  const final = await playToEnd(roomCode, members, state);
  assert.equal(final.game.moveHistory.length, 1);
  assert.equal(final.game.winner.playerId, members[0].playerId);
});

test('eight concurrent rooms stay isolated under interleaved play', async () => {
  const rooms = await Promise.all(
    [50, 60, 70, 80, 90, 100, 110, 120].map((target, i) => startGame(2 + (i % 3), target)),
  );

  // Interleave one move per room, round-robin, until every room finishes.
  let active = true;
  let guard = 0;
  while (active) {
    guard += 1;
    assert.ok(guard < 2000);
    active = false;
    for (const room of rooms) {
      if (room.state.game.status !== 'active') continue;
      active = true;
      const activeId = room.state.game.currentPlayerId;
      const member = room.members.find((m) => m.playerId === activeId);
      const { allowed } = room.state.game.selectable;
      const response = await ask(member.socket, 'game:move', {
        roomCode: room.roomCode,
        playerId: member.playerId,
        sessionToken: member.sessionToken,
        number: allowed[allowed.length - 1],
      });
      assert.equal(response.ok, true, response.message);
      room.state = response.state;
    }
  }

  for (const room of rooms) {
    assert.equal(room.state.game.status, 'completed');
    assert.equal(room.state.game.currentScore, room.state.game.targetNumber);
    assert.equal(
      room.state.game.moveHistory.reduce((s, m) => s + m.selectedNumber, 0),
      room.state.game.targetNumber,
    );
  }
});

test('a stale revision from a laggy client is rejected after the turn advanced', async () => {
  const { roomCode, members, state } = await startGame(2, 100);
  const first = members[0];

  const ok = await ask(first.socket, 'game:move', {
    roomCode,
    playerId: first.playerId,
    sessionToken: first.sessionToken,
    number: 4,
    expectedRevision: state.game.turnRevision,
  });
  assert.equal(ok.ok, true);

  // A second frame carrying the old revision (e.g. a queued tap) is refused.
  const stale = await ask(first.socket, 'game:move', {
    roomCode,
    playerId: first.playerId,
    sessionToken: first.sessionToken,
    number: 5,
    expectedRevision: state.game.turnRevision,
  });
  assert.equal(stale.ok, false);
  assert.equal(stale.code, 'STALE_TURN');

  const room = server.rooms.store.get(roomCode);
  assert.equal(room.game.currentScore, 4, 'the stale frame changed nothing');
  assert.equal(room.game.moveHistory.length, 1);
});
