import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeArchive, plugin } from "./harness.mjs";
import { doc, NS050, CARUSO } from "./fixtures.mjs";

const nsDoc = doc("NS050", "Another Day, Another Way", "No-Source Netlabel", ["netlabels"]);

test("a song is found by its title inside an album", async () => {
  const { fetchImpl } = fakeArchive({ search: () => [nsDoc], items: { NS050 } });
  const p = await plugin({ fetchImpl });
  const { songs } = await p.findSongs("christmas with mr rice");
  assert.equal(songs[0].title, "Christmas with Mr. Rice");
  assert.equal(songs[0].ref, "track:NS050/01-NS050-Multi-Panel_Christmas-With-Mr-Rice.mp3");
  assert.equal(songs[0].album, "Another Day, Another Way");
  assert.equal(songs[0].albumId, "NS050");
  assert.equal(songs[0].artist, "Multi-Panel");
  assert.equal(songs[0].year, 2012);
  assert.equal(songs[0].kind, "music");
  assert.equal(songs[0].secs, 240.9);
});

test("an artist search lists that artist's songs first", async () => {
  const mixed = { metadata: NS050.metadata, files: [
    { name: "a.mp3", format: "VBR MP3", source: "original", title: "Multi Panel Blues", track: "1", length: "100", artist: "Other" },
    { name: "b.mp3", format: "VBR MP3", source: "original", title: "Rice", track: "2", length: "100", artist: "Multi-Panel" },
  ] };
  const { fetchImpl } = fakeArchive({ search: () => [nsDoc], items: { NS050: mixed } });
  const p = await plugin({ fetchImpl });
  const { songs } = await p.findSongs("multi panel");
  const first = songs.findIndex((s) => s.artist !== "Multi-Panel");
  const last = songs.map((s) => s.artist).lastIndexOf("Multi-Panel");
  assert.ok(last >= 0 && first >= 0, "both kinds present");
  assert.ok(last < first, "artist matches come first");
});

test("no matching track: albums only, songs empty", async () => {
  const { fetchImpl } = fakeArchive({ search: () => [nsDoc], items: { NS050 } });
  const p = await plugin({ fetchImpl });
  const out = await p.findSongs("another day another way");
  assert.deepEqual(out.songs, []);
  assert.deepEqual(out.albums.map((a) => a.id), ["NS050"]);
});

test("it opens at most 8 albums and never more than 6 at once", async () => {
  const docs = Array.from({ length: 12 }, (_, i) => doc("a" + i, "Album " + i, "X", ["netlabels"]));
  const items = Object.fromEntries(docs.map((d) => [d.identifier, CARUSO]));
  let now = 0;
  let peak = 0;
  const inner = fakeArchive({ search: () => docs, items });
  const fetchImpl = async (url) => {
    if (!String(url).includes("/metadata/")) return inner.fetchImpl(url);
    now++;
    peak = Math.max(peak, now);
    await new Promise((r) => setImmediate(r));
    now--;
    return inner.fetchImpl(url);
  };
  const p = await plugin({ fetchImpl });
  await p.findSongs("caruso");
  assert.equal(inner.asked.filter((u) => u.includes("/metadata/")).length, 8);
  assert.ok(peak <= 6);
});

test("the query is free text over the enabled collections, cleaned", async () => {
  const off = fakeArchive();
  await (await plugin({ fetchImpl: off.fetchImpl, config: { liveShows: false } })).findSongs("Rock & Roll AND/OR 'x'");
  const q = new URL(off.asked[0]).searchParams.get("q");
  assert.ok(q.endsWith('"Rock Roll x"'), q);
  assert.ok(!q.includes("collection:(etree)") && !q.includes("librivoxaudio"), q);
  assert.ok(q.includes("collection:(netlabels)") && q.includes("collection:(oldtimeradio)"), q);
  const on = fakeArchive();
  await (await plugin({ fetchImpl: on.fetchImpl })).findSongs("rock");
  assert.ok(new URL(on.asked[0]).searchParams.get("q").includes("collection:(etree)"));
});

test("entryOf gives a queue entry", async () => {
  const { fetchImpl } = fakeArchive({ search: () => [nsDoc], items: { NS050 } });
  const p = await plugin({ fetchImpl });
  const { songs } = await p.findSongs("christmas with mr rice");
  assert.deepEqual(p.entryOf(songs[0]), {
    ref: songs[0].ref, title: "Christmas with Mr. Rice", artist: "Multi-Panel",
    still: "https://archive.org/services/img/NS050", runtimeMinutes: 4,
  });
});

test("an audiobook tagged in a music collection never yields songs", async () => {
  const book = { metadata: { ...NS050.metadata, collection: ["netlabels", "librivoxaudio"] }, files: NS050.files };
  const { fetchImpl } = fakeArchive({ search: () => [nsDoc], items: { NS050: book } });
  const p = await plugin({ fetchImpl });
  assert.deepEqual((await p.findSongs("christmas with mr rice")).songs, []);
});
