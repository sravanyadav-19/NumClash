/**
 * Storage boundary for rooms.
 *
 * The server only ever talks to this interface, so swapping in Redis/Postgres
 * later means implementing these five methods — no changes to socket handlers
 * or game rules. Values are opaque plain objects (they are JSON-serialisable by
 * construction, since room state comes from the engine).
 */

export class InMemoryRoomStore {
  constructor() {
    /** @type {Map<string, object>} */
    this.rooms = new Map();
  }

  get(code) {
    return this.rooms.get(code) ?? null;
  }

  set(code, room) {
    this.rooms.set(code, room);
    return room;
  }

  delete(code) {
    return this.rooms.delete(code);
  }

  values() {
    return [...this.rooms.values()];
  }

  get size() {
    return this.rooms.size;
  }
}
