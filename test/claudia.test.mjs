import assert from "node:assert/strict";
import { test } from "node:test";
import { plugin, rejection } from "./harness.mjs";

const answer = (obj) => ({ json: JSON.stringify(obj), model: "m" });
const withDoor = (reply, seen = []) => plugin({ protocol: { call: async (alias, call, arg) => (seen.push({ alias, call, arg }), reply) } });

test("a valid answer gives a clean recipe and explain trimmed to 300", async () => {
  const seen = [];
  const p = await withDoor(answer({ name: "Tangos", collections: ["78rpm", "evil"], subjects: ["tango"], creators: [], explain: "x".repeat(400) + "\u0007" }), seen);
  const r = await p.askRecipe("tangos viejos", []);
  assert.deepEqual(r.recipe.collections, ["78rpm"]);
  assert.equal(r.explain.length, 300);
  assert.equal(seen[0].alias, "claudia");
  assert.equal(seen[0].call, "askJson");
  assert.equal(seen[0].arg.language, "es");
  assert.ok(seen[0].arg.maxTokens <= 400);
});

test("invalid JSON or an annulled recipe gives null", async () => {
  assert.equal(await (await withDoor({ json: "nope" })).askRecipe("x", []), null);
  assert.equal(await (await withDoor(answer({ collections: ["evil"], explain: "a" }))).askRecipe("x", []), null);
});

test("without ClaudIA: provider_missing and install", async () => {
  const p = await plugin({});
  const e = await rejection(p.askRecipe("x", []));
  assert.equal(e.code, "provider_missing");
  assert.equal(p.aiFailure(e).install, true);
  const o = p.aiFailure({ code: "timeout" });
  assert.ok(o.toast && !o.install);
});

test("the prompt carries at most 20 songs, only title and artist", async () => {
  const seen = [];
  const p = await withDoor(answer({ collections: ["78rpm"], explain: "ok" }), seen);
  const history = Array.from({ length: 30 }, (_, i) => ({ title: `T${i}`, artist: `A${i}`, ref: `SECRET${i}`, url: "https://x/SECRET" }));
  await p.askRecipe("algo", history);
  const prompt = seen[0].arg.prompt;
  assert.ok(prompt.includes("T19") && !prompt.includes("T20"));
  assert.ok(!prompt.includes("SECRET"));
});
