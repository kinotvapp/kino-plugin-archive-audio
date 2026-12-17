import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeArchive, plugin } from "./harness.mjs";
import { doc, NS050, ALICE, CARUSO } from "./fixtures.mjs";

const nsDoc = doc("NS050", "Another Day, Another Way", "No-Source Netlabel", ["netlabels"]);
const R = (k) => `track:NS050/${k}`;
const F1 = "01-NS050-Multi-Panel_Christmas-With-Mr-Rice.mp3";
const F2 = "02-NS050-Full-Source_Prior-To-alt-ver.mp3";
const F3 = "03-NS050-Cocolixe_Swing-Low.mp3";
const song = (ref) => ({ ref, title: "t", artist: "a", album: "al", albumId: "NS050", kind: "music" });

async function setup(opts = {}) {
  const { fetchImpl, asked } = fakeArchive({ search: () => [nsDoc], items: { NS050, [ALICE.metadata.identifier]: ALICE, Caruso_part1: CARUSO } });
  const p = await plugin({ fetchImpl, ...opts });
  return { p, asked };
}
const ask = async (p, current) => {
  p.queue.seed({ current });
  const r = await p.queue.askUpNext(p);
  return r;
};

test("a list delivers its rest, then similar music", async () => {
  const { p } = await setup();
  p.startSession({ kind: "list", refs: [R(F1)], pending: [song(R(F2)), song(R(F3))], at: 1 });
  let r = await ask(p, R(F1));
  assert.deepEqual(r.tracks.map((x) => x.ref), [R(F2), R(F3)]);
  r = await ask(p, R(F3));
  assert.equal(r.answer, "tracks"); // nothing pending: similar music
  assert.equal(p.readSession().kind, "radio");
});

test("an album opened from Kino gets similar music, without the playing track", async () => {
  const { p } = await setup();
  const r = await ask(p, R(F1));
  assert.equal(r.answer, "tracks");
  assert.ok(r.tracks.length > 0 && r.tracks.every((x) => x.ref !== R(F1)));
  assert.equal(p.readSession().kind, "radio");
});

test("a mix stops", async () => {
  const { p } = await setup();
  p.startSession({ kind: "mix", refs: [R(F1)], pending: [], at: 1 });
  assert.equal((await ask(p, R(F1))).answer, "empty");
});

test("a radio asks for more and never repeats", async () => {
  const album = (id) => ({
    metadata: { identifier: id, title: id, creator: "Band " + id, date: "2010", collection: ["netlabels"] },
    files: [1, 2, 3, 4, 5, 6].map((n) => ({ name: `${id}-${n}.mp3`, format: "VBR MP3", source: "original", title: `S${n}`, track: String(n), length: "100", artist: "Band " + id })),
  });
  const ids = ["RA", "RB", "RC"];
  const { fetchImpl } = fakeArchive({ search: () => ids.map((i) => doc(i, i, "x", ["netlabels"])), items: Object.fromEntries(ids.map((i) => [i, album(i)])) });
  const p = await plugin({ fetchImpl });
  const seedRef = "track:RA/RA-1.mp3";
  const recipe = { name: "r", collections: ["netlabels"], subjects: [], creators: [] };
  p.startSession({ kind: "radio", refs: [seedRef], pending: [], recipe, at: 1 });
  const a = await ask(p, seedRef);
  assert.equal(a.answer, "tracks");
  const first = a.tracks.map((x) => x.ref);
  const b = await ask(p, first[0]);
  assert.equal(b.answer, "tracks");
  const second = b.tracks.map((x) => x.ref);
  assert.ok(first.length > 0 && second.length > 0);
  assert.ok(!first.includes(seedRef) && !second.includes(seedRef));
  assert.ok(second.every((r) => !first.includes(r)), "no repeats between refills");
});

test("with autoplay off an album stops", async () => {
  const { p } = await setup({ config: { autoplay: false } });
  assert.equal((await ask(p, R(F1))).answer, "empty");
});

test("the last chapter of an audiobook answers empty", async () => {
  const { p } = await setup();
  assert.equal((await ask(p, `track:${ALICE.metadata.identifier}/wonderland_ch_02.mp3`)).answer, "empty");
});

test("a ref outside the saved session never brings the old radio back", async () => {
  const { p } = await setup();
  const old = { name: "old", collections: ["78rpm"], subjects: ["jazz"], creators: [] };
  p.startSession({ kind: "radio", refs: ["track:other/x.mp3"], pending: [song("track:other/y.mp3")], recipe: old, at: 1 });
  const r = await ask(p, R(F1));
  assert.ok(r.tracks.every((x) => !x.ref.startsWith("track:other/")));
  assert.deepEqual(p.readSession().recipe.collections, ["netlabels"]);
});

test("queue permission revoked: nothing asked, no errors", async () => {
  const { p } = await setup({ queueRevoked: true });
  p.queue.seed({ current: R(F1) });
  assert.equal((await p.queue.askUpNext(p)).answer, "notAsked");
});

test("playerEvent: music enters the history, an audiobook does not", async () => {
  const { p } = await setup();
  const ev = (ref) => ({ type: "trackChanged", track: { queueId: "q", ref, title: "T", artist: "A" }, index: 0 });
  assert.equal(await p.playerEvent(ev("track:Caruso_part1/Caruso-AhLaPaternaMano.mp3")), null);
  assert.equal(await p.playerEvent(ev(`track:${ALICE.metadata.identifier}/wonderland_ch_01.mp3`)), null);
  assert.equal(await p.playerEvent({ type: "queueChanged" }), null);
  assert.equal(await p.playerEvent(null), null);
  assert.deepEqual(p.historyList().map((h) => h.ref), ["track:Caruso_part1/Caruso-AhLaPaternaMano.mp3"]);
});

test("an answer never passes 50", async () => {
  const { p } = await setup();
  const pending = Array.from({ length: 80 }, (_, i) => song(`track:NS050/p${i}.mp3`));
  p.startSession({ kind: "list", refs: [R(F1)], pending, at: 1 });
  const out = await p.upNext({ current: { ref: R(F1) }, queue: {} });
  assert.equal(out.tracks.length, 50);
  assert.equal(p.readSession().pending.length, 30);
});
