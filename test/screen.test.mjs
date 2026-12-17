// The screen (screen / screenEvent), built with the kit's own checker over a fake archive.org and a fake ClaudIA.
// Every tree and answer goes through the kit the way Kino reads it: `dropped` must stay empty.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createKino } from "../sdk/kino-shim.mjs";
import { loadPlugin } from "../sdk/sandbox.mjs";
import { checkScreenTree, checkScreenAnswer, fakeScreenContext, fakeScreenEvent } from "../sdk/screen.mjs";
import { kitScreenCall } from "../sdk/kit-call.mjs";
import { fakeArchive, root } from "./harness.mjs";
import { doc, NS050, CARUSO } from "./fixtures.mjs";

const manifest = JSON.parse(readFileSync(join(root, "kino-plugin.json"), "utf8"));
const CLAUDIA = "xuper-plugin/kino-plugin-claudia";
const nsDoc = doc("NS050", "Another Day, Another Way", "No-Source Netlabel", ["netlabels"]);
const caruso = doc("Caruso_part1", "Collected Works of Caruso part 1", "Caruso", ["78rpm"]);

const answerJson = (obj) => ({ json: JSON.stringify(obj), model: "m" });
const GOOD = answerJson({ name: "Tangos", collections: ["78rpm"], subjects: ["tango"], creators: [], explain: "Tangos viejos para leer." });

async function setup({ reply, config = {}, docs = [nsDoc, caruso] } = {}) {
  const { fetchImpl } = fakeArchive({ search: () => docs, items: { NS050, Caruso_part1: CARUSO } });
  const seen = [];
  const protocol = { call: async (alias, call, arg) => { seen.push({ alias, call, arg }); if (reply instanceof Error) throw reply; return reply; } };
  const { kino } = createKino(manifest, { config, lang: "es-CO", fetchImpl, protocol });
  globalThis.kino = kino;
  const { plugin } = await loadPlugin(join(root, "plugin.js"), kino);
  const opts = { allowSeries: true, settings: manifest.settings, apiVersion: manifest.apiVersion };
  const draw = async (over = {}) => checkScreenTree(await plugin.screen(fakeScreenContext({ installed: { [CLAUDIA]: true }, ...over })), over.lang || "es", undefined, opts);
  const send = async (name, over = {}) => {
    const answer = await kitScreenCall.run({ press: true, tick: false }, () => plugin.screenEvent(fakeScreenEvent(name, { installed: { [CLAUDIA]: true }, ...over })));
    return { answer, ...(answer === null ? { dropped: [] } : checkScreenAnswer(answer, "es", opts)) };
  };
  return { send, draw, seen, kino };
}

const find = (n, pred, out = []) => {
  if (!n || typeof n !== "object") return out;
  if (pred(n)) out.push(n);
  for (const v of Object.values(n)) if (v && typeof v === "object") find(v, pred, out);
  return out;
};
const has = (tree, re) => re.test(JSON.stringify(tree));
const state = (patch = {}) => ({ inputs: {}, ui: { hidden: {}, enabled: {}, open: {} }, ...patch });
const IMMERSIVE = { caps: ["immersive"], insets: { top: 37, bottom: 24, left: 0, right: 0 } };

test("before data arrives: skeletons; immersive when Kino can, one merged bar when it cannot", async () => {
  const t = await setup();
  const plain = await t.draw();
  assert.deepEqual(plain.dropped, []);
  assert.ok(find(plain.tree, (n) => n.type === "skeleton").length > 2);
  assert.equal(plain.tree.appBar.mergeWithKinoBar, true);
  assert.ok(!plain.tree.immersive);
  const im = await t.draw(IMMERSIVE);
  assert.deepEqual(im.dropped, []);
  assert.equal(im.tree.immersive, true);
  assert.equal(im.tree.appBar, null);
});

test("open builds the home without touching ClaudIA, and draws it in es and en", async () => {
  const t = await setup({ reply: GOOD });
  const opened = await t.send("open");
  assert.deepEqual(opened.dropped, []);
  assert.deepEqual(t.seen, [], "the AI is never used in open");
  assert.equal(opened.answer.state.tab, "home");
  assert.ok(opened.answer.state.home.songs.length >= 1 && opened.answer.state.home.songs.length <= 4);
  assert.ok(JSON.stringify(opened.answer.state).length < 64 * 1024);
  for (const over of [{}, IMMERSIVE]) {
    for (const lang of ["es", "en"]) {
      const r = await t.draw({ ...over, lang, state: state(opened.answer.state) });
      assert.deepEqual(r.dropped, [], `${JSON.stringify(over)} ${lang}`);
      assert.deepEqual(t.seen, [], "drawing never uses the AI");
    }
  }
  const es = await t.draw({ state: state(opened.answer.state) });
  const en = await t.draw({ lang: "en", state: state(opened.answer.state) });
  for (const w of [/¿Qué quieres escuchar\?/, /RADIO DEL DÍA/, /Estaciones/, /Canciones para ti/, /Audiolibros/, /Mi música/, /Inicio/]) assert.ok(has(es.tree, w), String(w));
  for (const w of [/What do you want to listen to\?/, /RADIO OF THE DAY/, /Stations/, /Songs for you/, /Audiobooks/, /My music/, /Home/]) assert.ok(has(en.tree, w), String(w));
  assert.ok(find(es.tree, (n) => n.type === "textInput" || n.type === "textfield" || n.key === "q").length >= 1, "the search field");
});

test("an open that fails shows an error with Reintentar", async () => {
  const t = await setup({ docs: [] });
  const opened = await t.send("open");
  assert.deepEqual(opened.dropped, []);
  const r = await t.draw({ state: state(opened.answer.state) });
  assert.deepEqual(r.dropped, []);
  assert.ok(opened.answer.state.home || opened.answer.state.error);
  const err = await t.draw({ state: state({ tab: "home", error: true }) });
  assert.deepEqual(err.dropped, []);
  assert.ok(has(err.tree, /Reintentar/));
});

test("search shows the songs that match", async () => {
  const t = await setup();
  const r = await t.send("search", { arg: "Swing Low" });
  assert.deepEqual(r.dropped, []);
  assert.ok(r.answer.state.results.songs.some((s) => /Swing Low/.test(s.title)));
  const drawn = await t.draw({ state: state(r.answer.state) });
  assert.deepEqual(drawn.dropped, []);
  assert.ok(has(drawn.tree, /Swing Low/));
});

test("a search where only the album matches shows the albums and says the song was not found", async () => {
  const t = await setup();
  const r = await t.send("search", { arg: "Another Day" });
  assert.equal(r.answer.state.results.songs.length, 0);
  assert.ok(r.answer.state.results.albums.length >= 1);
  for (const lang of ["es", "en"]) {
    const drawn = await t.draw({ lang, state: state(r.answer.state) });
    assert.deepEqual(drawn.dropped, []);
    assert.ok(has(drawn.tree, /Another Day, Another Way/));
    assert.ok(has(drawn.tree, lang === "es" ? /No encontré esa canción/ : /I couldn't find that song/));
  }
});

test("ask with ClaudIA shows the explanation, Reproducir, Radio sin fin and the songs", async () => {
  const t = await setup({ reply: GOOD });
  const r = await t.send("ask", { state: state({ inputs: { q: "tangos viejos" } }) });
  assert.deepEqual(r.dropped, []);
  assert.equal(t.seen[0].call, "askJson");
  assert.equal(r.answer.state.ai.explain, "Tangos viejos para leer.");
  assert.ok(r.answer.state.ai.songs.length >= 1);
  for (const lang of ["es", "en"]) {
    const drawn = await t.draw({ lang, state: state(r.answer.state) });
    assert.deepEqual(drawn.dropped, []);
    assert.ok(has(drawn.tree, /Tangos viejos para leer\./));
    assert.ok(has(drawn.tree, lang === "es" ? /Reproducir/ : /Play/));
    assert.ok(has(drawn.tree, lang === "es" ? /Radio sin fin/ : /Endless radio/));
  }
});

test("ask with doorStream streams the explanation and still asks for the recipe", async () => {
  const t = await setup({ reply: GOOD });
  const r = await t.send("ask", { caps: ["doorStream"], state: state({ inputs: { q: "tangos" } }) });
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.stream.key, "aiText");
  assert.equal(r.answer.stream.door.alias, "claudia");
  assert.equal(r.answer.stream.door.call, "askStream");
  assert.equal(r.answer.stream.done, "askDone");
  assert.ok(JSON.parse(r.answer.stream.door.argJson).prompt.includes("tangos"));
  assert.equal(t.seen[0].call, "askJson");
  const drawn = await t.draw({ caps: ["doorStream"], state: state(r.answer.state) });
  assert.ok(find(drawn.tree, (n) => n.key === "aiText").length >= 1);
  const done = await t.send("askDone", { arg: { key: "aiText", text: "Una mezcla de tangos." }, state: state(r.answer.state) });
  assert.deepEqual(done.dropped, []);
  assert.equal(done.answer.state.ai.explain, "Una mezcla de tangos.");
});

test("ask with garbage falls back to a normal search and a toast", async () => {
  const t = await setup({ reply: { json: "nope" } });
  const r = await t.send("ask", { state: state({ inputs: { q: "Swing Low" } }) });
  assert.deepEqual(r.dropped, []);
  assert.ok(r.answer.toast && r.answer.toast.text);
  assert.ok(r.answer.state.results.songs.some((s) => /Swing Low/.test(s.title)));
  assert.ok(!r.answer.state.ai);
  const down = await setup({ reply: Object.assign(new Error("x"), { code: "timeout" }) });
  const r2 = await down.send("ask", { state: state({ inputs: { q: "Swing Low" } }) });
  assert.ok(r2.answer.toast && r2.answer.state.results);
});

test("without ClaudIA the IA button is drawn and offers to install it", async () => {
  const t = await setup({ reply: Object.assign(new Error("none"), { code: "provider_missing" }) });
  const drawn = await t.draw({ installed: {}, state: state({ tab: "home", home: { radio: { name: "R", nameEn: "R", sub: "s", subEn: "s" }, songs: [] } }) });
  assert.deepEqual(drawn.dropped, []);
  assert.ok(has(drawn.tree, /IA/));
  const r = await t.send("ask", { installed: {}, state: state({ inputs: { q: "jazz" } }) });
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.go.installPlugin.repo, CLAUDIA);
  assert.deepEqual(t.seen, []);
});

test("playSong stores a list session with the rest and answers go.play", async () => {
  const t = await setup();
  const found = await t.send("search", { arg: "Caruso" });
  const songs = found.answer.state.results.songs;
  assert.ok(songs.length >= 2);
  const r = await t.send("playSong", { arg: { list: "results", i: 0 }, state: state(found.answer.state) });
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(r.answer.go.play, { ref: songs[0].ref, kind: "music", id: songs[0].albumId, title: songs[0].title });
  const sess = JSON.parse(t.kino.storage.get("sess1"));
  assert.equal(sess.kind, "list");
  assert.deepEqual(sess.refs, songs.map((s) => s.ref));
  assert.deepEqual(sess.pending.map((s) => s.ref), songs.slice(1).map((s) => s.ref));
});

test("station stores a radio session with its recipe and plays", async () => {
  const t = await setup();
  const r = await t.send("station", { arg: "jazz78" });
  assert.deepEqual(r.dropped, []);
  assert.ok(r.answer.go.play.ref.startsWith("track:"));
  const sess = JSON.parse(t.kino.storage.get("sess1"));
  assert.equal(sess.kind, "radio");
  assert.deepEqual(sess.recipe.collections, ["78rpm"]);
});

test("playMix and radioMix start a mix and a radio from the AI answer", async () => {
  const t = await setup({ reply: GOOD });
  const asked = await t.send("ask", { state: state({ inputs: { q: "tangos" } }) });
  const mix = await t.send("playMix", { state: state(asked.answer.state) });
  assert.deepEqual(mix.dropped, []);
  assert.equal(JSON.parse(t.kino.storage.get("sess1")).kind, "mix");
  assert.ok(mix.answer.go.play.ref);
  const radio = await t.send("radioMix", { state: state(asked.answer.state) });
  const s = JSON.parse(t.kino.storage.get("sess1"));
  assert.equal(s.kind, "radio");
  assert.ok(s.recipe && radio.answer.go.play);
});

test("myRadio without history plays the station of the day and never calls the AI; fresh saved recipe is reused", async () => {
  const t = await setup({ reply: GOOD });
  const a = await t.send("myRadio");
  assert.deepEqual(a.dropped, []);
  assert.ok(a.answer.go.play);
  assert.deepEqual(t.seen, []);
  t.kino.storage.set("radio1", JSON.stringify({ recipe: { name: "Mine", collections: ["78rpm"], subjects: ["tango"], creators: [] }, explain: "e", at: Date.now() }));
  t.kino.storage.set("hist1", JSON.stringify([{ ref: "track:x/y.mp3", title: "T", artist: "A" }]));
  const b = await t.send("myRadio");
  assert.ok(b.answer.go.play);
  assert.deepEqual(t.seen, [], "a recipe under a day old is not asked again");
  t.kino.storage.set("radio1", JSON.stringify({ recipe: { name: "Old", collections: ["78rpm"], subjects: ["tango"], creators: [] }, explain: "e", at: Date.now() - 2 * 86400000 }));
  const c = await t.send("myRadio");
  assert.ok(c.answer.go.play);
  assert.equal(t.seen.length, 1, "an old one is renewed in this tap");
});

test("renewRadio asks ClaudIA for a new recipe and saves it", async () => {
  const t = await setup({ reply: GOOD });
  const r = await t.send("renewRadio");
  assert.deepEqual(r.dropped, []);
  assert.equal(t.seen.length, 1);
  assert.equal(JSON.parse(t.kino.storage.get("radio1")).recipe.name, "Tangos");
});

test("fav, unfav, album and songRadio", async () => {
  const t = await setup();
  const found = await t.send("search", { arg: "Caruso" });
  const song = found.answer.state.results.songs[0];
  const fav = await t.send("fav", { arg: song.ref, state: state(found.answer.state) });
  assert.deepEqual(fav.dropped, []);
  assert.ok(JSON.parse(t.kino.storage.get("fav1")).songs.some((s) => s.ref === song.ref));
  const un = await t.send("unfav", { arg: song.ref, state: state(found.answer.state) });
  assert.deepEqual(un.dropped, []);
  assert.equal(JSON.parse(t.kino.storage.get("fav1")).songs.length, 0);
  const album = await t.send("album", { arg: "NS050" });
  assert.deepEqual(album.answer.go.title, { ref: "item:NS050", kind: "music" });
  const radio = await t.send("songRadio", { arg: song.ref, state: state(found.answer.state) });
  assert.deepEqual(radio.dropped, []);
  assert.equal(JSON.parse(t.kino.storage.get("sess1")).kind, "radio");
  const menu = await t.send("songMenu", { arg: song.ref, state: state(found.answer.state) });
  assert.deepEqual(menu.dropped, []);
  assert.ok(menu.answer.menu.items.length >= 3 && menu.answer.menu.items.length <= 8);
});

test("tab switches the tab and the bottom bar is always drawn", async () => {
  const t = await setup();
  const r = await t.send("tab", { arg: "books" });
  assert.equal(r.answer.state.tab, "books");
  for (const tab of ["home", "stations", "books", "mine"]) {
    const drawn = await t.draw({ state: state({ tab }) });
    assert.deepEqual(drawn.dropped, [], tab);
    assert.ok(has(drawn.tree, /Estaciones/) && has(drawn.tree, /Mi música/), tab);
  }
});

test("retry reloads the home", async () => {
  const t = await setup();
  const r = await t.send("retry", { state: state({ tab: "home", error: true }) });
  assert.deepEqual(r.dropped, []);
  assert.equal(r.answer.state.error, false);
  assert.ok(r.answer.state.home);
});

// ---- Task 8: Estaciones, Audiolibros, Mi música and the TV ----
const TVCTX = { device: "tv", caps: ["focusDetails"], size: { widthClass: "expanded", heightClass: "medium", orientation: "landscape" } };
const TABLET = { size: { widthClass: "expanded", heightClass: "medium", orientation: "landscape" } };
const FAV_SONGS = [
  { ref: "track:NS050/a.mp3", title: "Song A", artist: "Artist A", album: "Another Day, Another Way", albumId: "NS050", secs: 100, kind: "music" },
  { ref: "track:Caruso_part1/b.mp3", title: "Song B", artist: "Caruso", albumId: "Caruso_part1", kind: "music" },
];
const BOOKS = [doc("Book1", "A Tale", "Someone", ["librivoxaudio"]), doc("Book2", "Dragnet", "Radio", ["oldtimeradio"])];
const ofType = (tree, type) => find(tree, (n) => n.type === type);

test("every tab draws with no node dropped on a phone, a tablet and a TV, in es and en", async () => {
  const t = await setup({ docs: [nsDoc, caruso, ...BOOKS] });
  t.kino.storage.set("fav1", JSON.stringify({ songs: FAV_SONGS, albums: [{ albumId: "NS050", album: "Another", artist: "x" }] }));
  const books = (await t.send("tab", { arg: "books" })).answer.state.books;
  for (const over of [{}, IMMERSIVE, TABLET, TVCTX]) {
    for (const lang of ["es", "en"]) {
      for (const tab of ["stations", "books", "mine"]) {
        const r = await t.draw({ ...over, lang, state: state({ tab, books }) });
        assert.deepEqual(r.dropped, [], `${tab} ${lang} ${JSON.stringify(over)}`);
      }
    }
  }
  const home = (await t.send("open")).answer.state;
  for (const lang of ["es", "en"]) assert.deepEqual((await t.draw({ ...TVCTX, lang, state: state(home) })).dropped, [], "home on a TV");
});

test("stations draws every station; on a TV they are titleCards with focusData", async () => {
  const t = await setup();
  const phone = await t.draw({ state: state({ tab: "stations" }) });
  assert.equal(find(phone.tree, (n) => String(n.key).startsWith("station-")).length, 6);
  const tv = await t.draw({ ...TVCTX, state: state({ tab: "stations" }) });
  assert.equal(ofType(tv.tree, "titleCard").length, 6);
  assert.ok(has(tv.tree, /focusData/));
  const noFocus = await t.draw({ ...TVCTX, caps: [], state: state({ tab: "stations" }) });
  assert.ok(!has(noFocus.tree, /focusData/), "no focusData without the cap");
});

test("on a TV the bottom bar becomes tabs on top and nothing is drawn in the close corner", async () => {
  const t = await setup();
  const tv = await t.draw({ ...TVCTX, state: state({ tab: "mine" }) });
  assert.equal(ofType(tv.tree, "tabs").length, 1);
  assert.equal(find(tv.tree, (n) => n.key === "nav").length, 0);
  assert.equal(find(tv.tree, (n) => n.key === "close").length, 0);
  assert.ok(!tv.tree.bottomNavigationBar);
  const phone = await t.draw({ state: state({ tab: "mine" }) });
  assert.equal(find(phone.tree, (n) => n.key === "nav").length, 1);
  assert.equal(ofType(phone.tree, "tabs").length, 0);
});

test("audiobooks load on the tab press, make no AI request and draw title rails", async () => {
  const t = await setup({ reply: GOOD, docs: [nsDoc, caruso, ...BOOKS] });
  const r = await t.send("tab", { arg: "books" });
  assert.deepEqual(r.dropped, []);
  assert.deepEqual(t.seen, [], "no AI request");
  assert.equal(r.answer.state.tab, "books");
  assert.ok(JSON.stringify(r.answer.state).length < 64 * 1024);
  const drawn = await t.draw({ state: state(r.answer.state) });
  assert.deepEqual(drawn.dropped, []);
  assert.ok(ofType(drawn.tree, "titleRail").length >= 1);
  assert.deepEqual(t.seen, []);
  const before = await t.draw({ state: state({ tab: "books" }) });
  assert.ok(find(before.tree, (n) => n.type === "skeleton").length >= 1, "skeleton while it loads");
  const down = await setup({ docs: new Response("x", { status: 500 }) });
  const bad = await down.send("tab", { arg: "books" });
  assert.deepEqual(bad.dropped, []);
  const err = await down.draw({ state: state(bad.answer.state) });
  assert.ok(has(err.tree, /Reintentar/));
});

test("My music: a friendly empty state, then the saved songs and albums, and unfav removes", async () => {
  const t = await setup();
  const empty = await t.draw({ state: state({ tab: "mine" }) });
  assert.deepEqual(empty.dropped, []);
  assert.equal(ofType(empty.tree, "emptyState").length, 1);
  t.kino.storage.set("fav1", JSON.stringify({ songs: FAV_SONGS, albums: [{ albumId: "NS050", album: "Another Day", artist: "x" }] }));
  const full = await t.draw({ state: state({ tab: "mine" }) });
  assert.deepEqual(full.dropped, []);
  assert.ok(has(full.tree, /Song A/) && has(full.tree, /Song B/) && has(full.tree, /Another Day/));
  const play = await t.send("playSong", { arg: "fav:1", state: state({ tab: "mine" }) });
  assert.deepEqual(play.dropped, []);
  assert.equal(play.answer.go.play.ref, FAV_SONGS[1].ref);
  const un = await t.send("unfav", { arg: FAV_SONGS[0].ref, state: state({ tab: "mine" }) });
  assert.deepEqual(un.dropped, []);
  const after = await t.draw({ state: state({ tab: "mine" }) });
  assert.ok(!has(after.tree, /Song A/) && has(after.tree, /Song B/));
  await t.send("unfav", { arg: "item:NS050", state: state({ tab: "mine" }) });
  assert.ok(!has((await t.draw({ state: state({ tab: "mine" }) })).tree, /Another Day/));
  t.kino.storage.set("fav1", JSON.stringify({ songs: FAV_SONGS, albums: [] }));
  const tv = await t.draw({ ...TVCTX, state: state({ tab: "mine" }) });
  assert.deepEqual(tv.dropped, []);
  assert.equal(ofType(tv.tree, "titleCard").length, 2);
});

test("unfav and fav answer a state patch so the screen is drawn again", async () => {
  const t = await setup();
  t.kino.storage.set("fav1", JSON.stringify({ songs: FAV_SONGS, albums: [] }));
  const st = state({ tab: "mine" });
  const un = await t.send("unfav", { arg: FAV_SONGS[0].ref, state: st });
  assert.deepEqual(un.dropped, []);
  assert.ok(un.answer.state && un.answer.toast);
  const drawn = await t.draw({ state: state({ tab: "mine", ...un.answer.state }) });
  assert.ok(!has(drawn.tree, /Song A/) && has(drawn.tree, /Song B/));
  const found = await t.send("search", { arg: "Caruso" });
  const fav = await t.send("fav", { arg: found.answer.state.results.songs[0].ref, state: state(found.answer.state) });
  assert.ok(fav.answer.state && fav.answer.toast);
});

test("final review: ask sends no listening history to the AI", async () => {
  const t = await setup({ reply: GOOD });
  t.kino.storage.set("hist1", JSON.stringify([{ ref: "track:x/y.mp3", title: "SecretSong", artist: "SecretBand" }]));
  await t.send("ask", { state: state({ inputs: { q: "tangos" } }) });
  assert.ok(!JSON.stringify(t.seen[0].arg).includes("SecretSong"));
  assert.ok(!JSON.stringify(t.seen[0].arg).includes("Recently played"));
});

test("final review: network presses show the busy skeleton at once and every answer hides it", async () => {
  const t = await setup({ reply: GOOD });
  const d = await t.draw({ state: state({ tab: "home" }) });
  assert.equal(find(d.tree, (n) => n.key === "busy" && n.hidden === true).length, 1);
  assert.ok(find(d.tree, (n) => n.key === "ask")[0].onTap.ui.some((o) => o.show === "busy"));
  for (const r of [await t.send("search", { arg: "Caruso" }), await t.send("tab", { arg: "books" }), await t.send("tab", { arg: "mine" }), await t.send("station", { arg: "nope" })]) {
    assert.deepEqual(r.answer.ui, [{ hide: "busy" }, { show: "body" }]);
  }
});

test("final review: myRadio with history and ClaudIA and no saved radio patches the card", async () => {
  const t = await setup({ reply: GOOD });
  t.kino.storage.set("hist1", JSON.stringify([{ ref: "track:x/y.mp3", title: "T", artist: "A" }]));
  const r = await t.send("myRadio");
  assert.deepEqual(r.dropped, []);
  assert.ok(r.answer.go.play);
  assert.equal(r.answer.state.home.radio.mine, true);
  assert.equal(r.answer.state.home.radio.name, "Tangos");
});

test("final review: Guardar disco from the song menu lands in Mi música > Discos and unfav removes it", async () => {
  const t = await setup();
  const found = await t.send("search", { arg: "Caruso" });
  const song = found.answer.state.results.songs[0];
  const menu = await t.send("songMenu", { arg: song.ref, state: state(found.answer.state) });
  assert.ok(find(menu.answer.menu, (n) => n.onTap && n.onTap.event.name === "favAlbum").length === 1);
  const saved = await t.send("favAlbum", { arg: song.ref, state: state(found.answer.state) });
  assert.deepEqual(saved.dropped, []);
  assert.ok(saved.answer.state && saved.answer.toast);
  assert.ok(has((await t.draw({ state: state({ tab: "mine" }) })).tree, /Caruso/));
  assert.equal(JSON.parse(t.kino.storage.get("fav1")).albums[0].albumId, song.albumId);
  await t.send("unfav", { arg: "item:" + song.albumId, state: state({ tab: "mine" }) });
  assert.equal(JSON.parse(t.kino.storage.get("fav1")).albums.length, 0);
});

test("final review: immersive top spacer follows the real inset; the tag, toast, kind and title edge cases", async () => {
  const t = await setup({ reply: GOOD, docs: [] });
  const d = await t.draw({ caps: ["immersive"], insets: { top: 60, bottom: 24, left: 0, right: 0 }, state: state({ tab: "home" }) });
  assert.deepEqual(d.dropped, []);
  assert.ok(find(d.tree, (n) => n.key === "topGap")[0].style.h >= 68);
  // the AI answered but nothing matched: the distinct toast, a regular search
  const r = await t.send("ask", { state: state({ inputs: { q: "zzz" } }) });
  assert.match(r.answer.toast.text, /No encontré música para eso/);
  // a stored favourite without a title does not break the menu
  t.kino.storage.set("fav1", JSON.stringify({ songs: [{ ref: "track:a/b.mp3", albumId: "a", kind: "podcast" }], albums: [] }));
  const m = await t.send("songMenu", { arg: "track:a/b.mp3", state: state({}) });
  assert.ok(m.answer.menu);
  const p = await t.send("playSong", { arg: "fav:0", state: state({}) });
  assert.equal(p.answer.go.play.kind, "podcast");
});

test("the home invites once, on a phone, to add Archive Music to the home screen", async () => {
  const t = await setup({ reply: GOOD });
  const opened = await t.send("open");
  const st = () => state(opened.answer.state);
  const card = async (over = {}) => find((await t.draw({ state: st(), ...over })).tree, (n) => n.key === "home-pin").length;
  assert.equal(await card(), 1);
  assert.equal(await card(TVCTX), 0, "never on a TV");
  const order = (await t.draw({ state: st() })).tree;
  const keys = find(order, (n) => n.key === "home-pin" || n.key === "radioCard" || n.key === "hello" || n.key === "q").map((n) => n.key);
  assert.ok(keys.indexOf("radioCard") > keys.indexOf("home-pin") && keys.indexOf("home-pin") === 0, "the pin card is the first card, before the radio card and the search: " + keys);
  const no = await t.send("pinNo", { state: st() });
  assert.deepEqual(no.dropped, []);
  assert.ok(!no.answer.go, "no shortcut");
  assert.ok(no.answer.state);
  assert.equal(await card(), 0);
  const t2 = await setup({ reply: GOOD });
  const o2 = await t2.send("open");
  const yes = await t2.send("pinYes", { state: state(o2.answer.state) });
  assert.deepEqual(yes.dropped, []);
  assert.equal(yes.answer.go.addShortcut, true);
  assert.ok(yes.answer.state);
  assert.equal(find((await t2.draw({ state: state(o2.answer.state) })).tree, (n) => n.key === "home-pin").length, 0);
});
