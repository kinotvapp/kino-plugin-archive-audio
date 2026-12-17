import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { root, validate } from "./harness.mjs";

test("the manifest is 2.0.1 at apiVersion 35 with screen, queue and ClaudIA as an optional door", async () => {
  const r = await validate(root);
  assert.deepEqual(r.problems, []);
  const m = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));
  assert.equal(m.version, "2.0.1");
  assert.deepEqual(m.screen.opensFrom, ["menu", "settings"]);
  assert.equal(m.screen.settingsButton.label, "Abrir Archive Music");
  assert.equal(m.apiVersion, 35);
  assert.ok(m.capabilities.includes("screen") && m.capabilities.includes("queue"));
  assert.deepEqual(m.consumes.claudia.calls, ["askJson", "askStream"]);
  assert.ok(m.recommends.includes("xuper-plugin/kino-plugin-claudia"));
  assert.equal(m.bundles, undefined);
  assert.equal(m.settings.find((s) => s.key === "autoplay").default, true);
});
