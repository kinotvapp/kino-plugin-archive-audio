// What the plugin's own lists may ask archive.org for: no old-time radio, 78s old enough to be free, licensed netlabels.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fakeArchive, plugin } from "./harness.mjs";
import { CARUSO, NS050, doc } from "./fixtures.mjs";

const OLD = `(collection:(78rpm) AND year:[1890 TO ${new Date().getFullYear() - 101}])`;
const FREE = "(collection:(netlabels) AND licenseurl:(*creativecommons* OR *publicdomain*))";
const docs = [doc("NS050", "Another Day", "Band", ["netlabels"]), doc("Caruso_part1", "Caruso", "Caruso", ["78rpm"])];
const archive = () => fakeArchive({ search: () => docs, items: { NS050, Caruso_part1: CARUSO } });
const queries = (asked) => asked.filter((u) => u.includes("advancedsearch")).map((u) => new URL(u).searchParams.get("q"));
const times = (s, needle) => s.split(needle).length - 1;

test("home, section, categories, search, the screen and stations never ask for old radio and always limit 78s and netlabels", async () => {
  const { fetchImpl, asked } = archive();
  const p = await plugin({ fetchImpl });
  await p.home();
  for (const tab of ["music", "live", "books", "radio"]) await p.section({ tab });
  await p.categories();
  await p.search({ q: "caruso" });
  await p.findSongs("caruso");
  await p.screenEvent({ name: "open", state: {} });
  await p.screenEvent({ name: "tab", arg: "books", state: {} });
  for (const id of p.stationsAvailable()) await p.screenEvent({ name: "station", arg: id, state: {} });
  const all = queries(asked);
  for (const q of all) {
    assert.ok(!q.includes("oldtimeradio"), q);
    assert.equal(times(q, "collection:(78rpm)"), times(q, OLD), q);
    assert.equal(times(q, "collection:(netlabels)"), times(q, FREE), q);
  }
  assert.ok(all.some((q) => q.includes(OLD)) && all.some((q) => q.includes(FREE)));
});

test("a recipe's own years add to the 78rpm limit", async () => {
  const p = await plugin();
  const q = p.recipeQuery({ collections: ["78rpm"], yearFrom: 1910, yearTo: 1919 });
  assert.ok(q.includes(OLD) && q.includes("AND year:[1910 TO 1919]"), q);
});

test("the person's extra collection is not limited, whatever its name", async () => {
  for (const id of ["78rpm", "netlabels"]) {
    const { fetchImpl, asked } = archive();
    const p = await plugin({ fetchImpl, config: { extraCollection: id } });
    await p.browse("extra:new", null);
    assert.equal(queries(asked)[0], `collection:(${id}) AND mediatype:(audio OR etree)`);
  }
});

test("a saved radio that names old radio still plays: what is left of it, or the station of the day", async () => {
  for (const collections of [["oldtimeradio", "78rpm"], ["oldtimeradio"]]) {
    const { fetchImpl, asked } = archive();
    const p = await plugin({ fetchImpl });
    p.saveMyRadio({ recipe: { name: "Mine", collections, subjects: [], creators: [] }, explain: "e", at: Date.now() });
    await p.screenEvent({ name: "open", state: {} });
    const played = await p.screenEvent({ name: "myRadio", state: {} });
    assert.ok(played.go.play.ref.startsWith("track:"), String(collections));
    assert.ok(queries(asked).every((q) => !q.includes("oldtimeradio")));
  }
});
