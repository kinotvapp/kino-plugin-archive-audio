import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeArchive, plugin } from "./harness.mjs";
import { doc, NS050 } from "./fixtures.mjs";

test("cleanRecipe keeps only whitelisted collections", async () => {
  const p = await plugin();
  const r = p.cleanRecipe({ name: "x", collections: ["librivoxaudio", "foo", "78rpm"], subjects: [], creators: [] });
  assert.deepEqual(r.collections, ["78rpm"]);
  assert.equal(p.cleanRecipe({ collections: ["librivoxaudio", "foo"] }), null);
  assert.equal(p.cleanRecipe("junk"), null);
  assert.equal(p.cleanRecipe(null), null);
});

test("cleanRecipe cleans subjects, at most 5", async () => {
  const p = await plugin();
  const r = p.cleanRecipe({ collections: ["78rpm"], subjects: ['jazz" OR x', "a", "b", "c", "d", "e", "f", "  "], creators: [42, "Duke 'Ellington'"] });
  assert.equal(r.subjects[0], "jazz x");
  assert.equal(r.subjects.length, 5);
  assert.deepEqual(r.creators, ["Duke Ellington"]);
});

test("cleanRecipe fixes years", async () => {
  const p = await plugin();
  const swapped = p.cleanRecipe({ collections: ["78rpm"], yearFrom: 1959, yearTo: 1940 });
  assert.deepEqual([swapped.yearFrom, swapped.yearTo], [1940, 1959]);
  const bad = p.cleanRecipe({ collections: ["78rpm"], yearFrom: 1500, yearTo: 1949 });
  assert.equal(bad.yearFrom, undefined);
  assert.equal(bad.yearTo, 1949);
});

test("etree goes when liveShows is off", async () => {
  const p = await plugin({ config: { liveShows: false } });
  assert.deepEqual(p.cleanRecipe({ collections: ["etree", "78rpm"] }).collections, ["78rpm"]);
  assert.equal(p.cleanRecipe({ collections: ["etree"] }), null);
  assert.ok(!p.stationsAvailable().includes("live70"));
  const on = await plugin();
  assert.ok(on.stationsAvailable().includes("live70"));
});

test("recipeQuery has no stray quotes or operators from the text", async () => {
  const p = await plugin();
  const r = p.cleanRecipe({ collections: ["78rpm", "etree"], subjects: ['jazz" OR x', "a AND b NOT"], creators: ['"; AND'], yearFrom: 1940, yearTo: 1949 });
  const q = p.recipeQuery(r);
  assert.equal((q.match(/"/g) || []).length % 2, 0);
  assert.ok(!q.includes("NOT"));
  assert.ok(q.includes("collection:(78rpm)") && q.includes("[1940 TO 1949]"));
});

test("stations have the mockup colors and texts", async () => {
  const p = await plugin();
  const ids = ["jazz78", "live70", "netlabelsWork", "radioMystery", "classical", "latin"];
  const colors = ["#1E3A5F", "#6B2E1F", "#0F4C4A", "#4A2A5E", "#3E4A1E", "#7A4E12"];
  ids.forEach((id, i) => {
    const s = p.STATIONS[id];
    assert.equal(s.color, colors[i]);
    for (const k of ["tag", "tagEn", "name", "nameEn"]) assert.ok(s[k], `${id}.${k}`);
    assert.ok(p.cleanRecipe(s.recipe), id);
  });
});

test("songsOfRecipe: no avoid refs, at most 2 per album, varies the page", async () => {
  const many = { metadata: NS050.metadata, files: Array.from({ length: 6 }, (_, i) => ({ name: `t${i}.mp3`, format: "VBR MP3", source: "original", title: `T${i}`, track: String(i + 1), length: "100", artist: "A" })) };
  const pages = [];
  const { fetchImpl } = fakeArchive({ search: (q, params) => (pages.push(params.get("page")), [doc("NS050", "X", "Y", ["netlabels"]), doc("NS051", "Z", "Y", ["netlabels"])]), items: { NS050: many, NS051: many } });
  const p = await plugin({ fetchImpl });
  const recipe = p.cleanRecipe({ collections: ["netlabels"] });
  const songs = await p.songsOfRecipe(recipe, { count: 20, avoid: ["track:NS050/t0.mp3"], seed: 3 });
  assert.ok(!songs.some((s) => s.ref === "track:NS050/t0.mp3"));
  for (const id of ["NS050", "NS051"]) assert.ok(songs.filter((s) => s.albumId === id).length <= 2);
  assert.equal(songs.length, 4);
  await p.songsOfRecipe(recipe, { seed: 0 });
  assert.notEqual(pages[0], pages[1]);
});

test("recipeOfItem of a 1947 78rpm with subject jazz", async () => {
  const p = await plugin();
  const r = p.recipeOfItem({ title: "Disco", collections: ["78rpm", "audio_music", "librivoxaudio"], subjects: ["jazz"], year: 1947 });
  assert.deepEqual({ collections: r.collections, subjects: r.subjects, yearFrom: r.yearFrom, yearTo: r.yearTo }, { collections: ["78rpm"], subjects: ["jazz"], yearFrom: 1940, yearTo: 1949 });
  assert.equal(p.recipeOfItem({ title: "d", collections: ["78rpm"], subjects: [], year: 0 }).yearFrom, undefined);
});

test("a seed landing on an empty page falls back to page 1", async () => {
  const { fetchImpl, asked } = fakeArchive({ search: (q, params) => (params.get("page") === "1" ? [doc("NS050", "X", "Y", ["netlabels"])] : []), items: { NS050 } });
  const p = await plugin({ fetchImpl });
  const songs = await p.songsOfRecipe(p.cleanRecipe({ collections: ["netlabels"] }), { seed: 4 });
  assert.ok(songs.length > 0);
  assert.equal(asked.filter((u) => u.includes("advancedsearch")).length, 2);
  assert.ok((await p.songsOfRecipe(p.cleanRecipe({ collections: ["netlabels"] }), { seed: NaN })).length > 0);
});

test("songsOfRecipe with no valid collection asks nothing", async () => {
  const { fetchImpl, asked } = fakeArchive({ search: () => [] });
  const p = await plugin({ fetchImpl });
  assert.deepEqual(await p.songsOfRecipe({ collections: [] }), []);
  assert.deepEqual(await p.songsOfRecipe({ collections: ["librivoxaudio"] }), []);
  assert.deepEqual(await p.songsOfRecipe(p.recipeOfItem({ title: "t", collections: ["x"], subjects: [] })), []);
  assert.equal(asked.length, 0);
});

test("a string year never reaches the query", async () => {
  const p = await plugin();
  const q = p.recipeQuery({ collections: ["78rpm"], yearFrom: '1940" OR x', yearTo: "1949" });
  assert.ok(!q.includes("OR x") && q.includes("[1940 TO 1949]"));
  assert.equal(p.recipeQuery({ collections: [] }), null);
});
