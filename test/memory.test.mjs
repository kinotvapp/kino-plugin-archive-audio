import test from "node:test";
import assert from "node:assert/strict";
import { plugin } from "./harness.mjs";

const song = (i) => ({ ref: `track:a${i}/f`, title: `T${i}`, artist: "A", album: "Al", albumId: `a${i}`, year: 1950, secs: 10, kind: "track", junk: 1 });

test("history: dedupes, newest first, capped at 30, only 3 fields", async () => {
  const p = await plugin();
  for (let i = 0; i < 40; i++) p.recordPlayed({ ...song(i), extra: 1 });
  p.recordPlayed(song(39));
  const h = p.historyList();
  assert.equal(h.length, 30);
  assert.equal(h[0].ref, "track:a39/f");
  assert.equal(new Set(h.map((x) => x.ref)).size, 30);
  assert.deepEqual(Object.keys(h[1]), ["ref", "title", "artist"]);
});

test("favorites: add, remove, isFav, caps", async () => {
  const p = await plugin();
  p.favAdd(song(1));
  p.favAdd({ albumId: "x", album: "X", artist: "Y", extra: 1 });
  assert.ok(p.isFav("track:a1/f") && p.isFav("item:x"));
  assert.deepEqual(p.favList().albums, [{ albumId: "x", album: "X", artist: "Y" }]);
  assert.equal(p.favList().songs[0].junk, undefined);
  p.favRemove("track:a1/f");
  p.favRemove("item:x");
  assert.ok(!p.isFav("track:a1/f") && !p.isFav("item:x"));
  for (let i = 0; i < 310; i++) p.favAdd({ ref: `track:s${i}/f`, title: "t" });
  for (let i = 0; i < 110; i++) p.favAdd({ albumId: `b${i}`, album: "a" });
  assert.equal(p.favList().songs.length, 300);
  assert.equal(p.favList().albums.length, 100);
  assert.ok(!p.isFav("track:s0/f") && p.isFav("track:s309/f"));
});

test("full storage: the cache gives way to a favorite, and clearing is not needed", async () => {
  const p = await plugin();
  const blob = "x".repeat(40 * 1024);
  for (let i = 0; i < 6; i++) {
    try { p.kino.storage.set(`meta2:${i}`, JSON.stringify({ at: i, v: blob })); } catch { break; }
  }
  p.kino.storage.set("pad", "y".repeat(256 * 1024 - JSON.stringify(Object.fromEntries(p.kino.storage.keys().map((k) => [k, p.kino.storage.get(k)]))).length - 200));
  assert.throws(() => p.kino.storage.set("probe", "z".repeat(1000)), { code: "too_large" });
  p.favAdd(song(7));
  assert.ok(p.isFav("track:a7/f"));
});

test("session and radio: round trip, corrupt JSON reads as null", async () => {
  const p = await plugin();
  assert.equal(p.readSession(), null);
  p.startSession({ kind: "mix", refs: ["a"], pending: [song(1)], at: 5 });
  assert.equal(p.readSession().refs[0], "a");
  p.kino.storage.set("sess1", "{broken");
  assert.equal(p.readSession(), null);
  p.kino.storage.set("radio1", "{broken");
  assert.equal(p.myRadio(), null);
  p.saveMyRadio({ recipe: { name: "r" }, explain: "e", at: 1 });
  assert.deepEqual(p.myRadio(), { recipe: { name: "r" }, explain: "e", at: 1 });
});
