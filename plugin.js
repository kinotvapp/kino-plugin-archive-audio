// @ts-check
/// <reference path="./kino.d.ts" />
// Kino plugin: Archive Music -- free music, live concerts, audiobooks and old-time radio from archive.org.
// The reference audio plugin (apiVersion 35). Read it top to bottom:
//   1. archive.org client   2. texts   3. collections and lists   4. the tracks of an item   5. metadata cache
//   6. search   7. home and browse   8. section and categories   9. episodes and resolve   10. settings form
//   11. songs and recipes   12. ClaudIA   13. memory   14. queue   15. screen
// Declared hosts: archive.org and *.archive.org (a download redirects to a storage node such as dn601307.us.archive.org,
// and a wildcard does not cover its own bare domain).

const BASE = "https://archive.org";
// archive.org identifiers: letters, digits, dot, underscore, dash. Also a valid Kino item id.
const VALID_ID = /^[A-Za-z0-9._-]{1,100}$/;

// ---- 1. archive.org client ------------------------------------------------------------------------------------

// Throws only AFTER its first await (README section 6). archive.org answers some failures with 200 and an HTML page
// (rate limiting) or with a JSON `error`: both are "unavailable", with a sentence the person understands.
async function getJson(url) {
  const r = await kino.fetch(url);
  if (!r.ok) throw kino.error("unavailable", `archive.org answered ${r.status}`, { userMessage: t("unavailable") });
  let body;
  try {
    body = await r.json();
  } catch {
    throw kino.error("unavailable", "archive.org answered something that is not JSON", { userMessage: t("unavailable") });
  }
  if (body && body.error) throw kino.error("unavailable", `archive.org: ${String(body.error).slice(0, 150)}`, { userMessage: t("unavailable") });
  return body;
}

function poster(id) {
  return BASE + "/services/img/" + encodeURIComponent(id);
}

function downloadUrl(id, name) {
  return BASE + "/download/" + encodeURIComponent(id) + "/" + name.split("/").map(encodeURIComponent).join("/");
}

// archive.org metadata values are a string, an array of strings, a number or missing: one trimmed string.
function text(v) {
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string").join(", ").trim();
  return v == null ? "" : String(v).trim();
}

// Lowercase letters and digits only, accents folded: how two names are compared.
function squash(s) {
  const lower = String(s || "").toLowerCase();
  return (typeof lower.normalize === "function" ? lower.normalize("NFKD") : lower).replace(/[^a-z0-9]/g, "");
}

const FIELDS = ["identifier", "title", "creator", "year", "collection", "mediatype"];

// archive.org's search (advancedsearch.php). Docs with an identifier Kino can't use as an id are skipped.
async function searchDocs(query, { rows, page = 1, sort = "downloads desc" }) {
  const parts = ["q=" + encodeURIComponent(query)];
  for (const f of FIELDS) parts.push("fl%5B%5D=" + f);
  parts.push("sort%5B%5D=" + encodeURIComponent(sort), "rows=" + rows, "page=" + page, "output=json");
  const body = await getJson(BASE + "/advancedsearch.php?" + parts.join("&"));
  const docs = body && body.response && Array.isArray(body.response.docs) ? body.response.docs : [];
  return docs.filter((d) => d && typeof d.identifier === "string" && VALID_ID.test(d.identifier));
}

// A search doc as a Kino item. `creator` may be a list ("Wonder Band, Guest"); `year` a number.
function toItem(doc) {
  const item = { id: doc.identifier, ref: "item:" + doc.identifier, title: text(doc.title) || doc.identifier, kind: kindOf(doc.collection), poster: poster(doc.identifier) };
  const artist = text(doc.creator);
  if (artist) item.artist = artist.slice(0, 200);
  const year = parseInt(text(doc.year), 10);
  if (year) item.year = String(year);
  return item;
}

// ---- 2. texts -------------------------------------------------------------------------------------------------

// Every text the person reads, in Spanish and English: Kino does not translate a plugin's texts. An error's sentence
// (userMessage) names no domain and not the app: Kino hides a sentence that does and shows its own generic one. kino.lang is the
// person's language ("es-CO"); anything that is not Spanish reads English.
const TEXTS = {
  es: {
    unavailable: "El archivo no responde ahora. Intenta de nuevo en un rato.",
    noAudio: "Este álbum no tiene audio que se pueda reproducir.",
    gone: "Esta pista ya no está disponible.",
    chapter: "Capítulo {n}", episode: "Episodio {n}", track: "Pista {n}",
    q_mp3: "Normal (MP3)", q_light: "Liviana (64 kbps)", q_ogg: "Ogg Vorbis", q_flac: "Sin pérdida (FLAC)",
    row_netlabels: "Discos de netlabels", row_books: "Audiolibros", row_radio: "Radio clásica", row_extra: "Tu colección: {name}",
    tab_music: "Música", tab_live: "Conciertos", tab_books: "Audiolibros", tab_radio: "Radio",
    list_top: "Más escuchados", list_new: "Recién agregados", list_78rpm: "Discos de 78 rpm",
    heroBy: "De {artist}. El destacado de hoy.", heroPick: "El destacado de hoy.",
    genre_jazz: "Jazz", genre_classical: "Clásica", genre_electronic: "Electrónica", genre_liverock: "Rock en vivo",
    genre_blues: "Blues", genre_scifi: "Ciencia ficción (radio)", genre_mystery: "Misterio (radio)", genre_poetry: "Poesía",
    genre_children: "Cuentos infantiles",
    cacheStatus: "Caché: {n} álbumes, {kb} KB", cacheCleared: "Listo: se vació la caché",
    badCollection: "Escribe el identificador de una colección (por ejemplo, librivoxaudio) o su dirección en archive.org",
    emptyCollection: "Esa colección no existe o no tiene audio",
    typeSomething: "Escribe qué quieres escuchar", noMusic: "No encontré música para esa radio. Prueba con otra.",
    faved: "Guardada en Mi música", unfaved: "Quitada de Mi música", renewed: "Tu radio se renovó",
    aiFailed: "La IA no pudo responder ahora. Te muestro una búsqueda normal.",
    aiNoMusic: "No encontré música para eso; te muestro una búsqueda normal.",
    albumFaved: "Disco guardado en Mi música",
    aiInstall: "Instala ClaudIA para pedir música con IA.",
    autoplay: "Al terminar, seguir con música parecida",
  },
  en: {
    unavailable: "The archive isn't answering right now. Try again in a while.",
    noAudio: "This album has no audio that can be played.",
    gone: "This track is no longer available.",
    chapter: "Chapter {n}", episode: "Episode {n}", track: "Track {n}",
    q_mp3: "Standard (MP3)", q_light: "Light (64 kbps)", q_ogg: "Ogg Vorbis", q_flac: "Lossless (FLAC)",
    row_netlabels: "Netlabel albums", row_books: "Audiobooks", row_radio: "Old-time radio", row_extra: "Your collection: {name}",
    tab_music: "Music", tab_live: "Concerts", tab_books: "Audiobooks", tab_radio: "Radio",
    list_top: "Most played", list_new: "Recently added", list_78rpm: "78 rpm records",
    heroBy: "By {artist}. Today's pick.", heroPick: "Today's pick.",
    genre_jazz: "Jazz", genre_classical: "Classical", genre_electronic: "Electronic", genre_liverock: "Live rock",
    genre_blues: "Blues", genre_scifi: "Science fiction (radio)", genre_mystery: "Mystery (radio)", genre_poetry: "Poetry",
    genre_children: "Children's stories",
    cacheStatus: "Cache: {n} albums, {kb} KB", cacheCleared: "Done: the cache is empty",
    badCollection: "Type an archive.org collection identifier (for example, librivoxaudio) or its address",
    emptyCollection: "That collection doesn't exist or has no audio",
    typeSomething: "Type what you want to listen to", noMusic: "I couldn't find music for that radio. Try another.",
    faved: "Saved to My music", unfaved: "Removed from My music", renewed: "Your radio was renewed",
    aiFailed: "The AI couldn't answer right now. Here's a regular search.",
    aiNoMusic: "I found no music for that; here's a regular search.",
    albumFaved: "Album saved to My music",
    aiInstall: "Install ClaudIA to ask for music with AI.",
    autoplay: "When it ends, keep playing similar music",
  },
};

function t(key, vars) {
  const lang = String(kino.lang || "").toLowerCase().startsWith("es") ? "es" : "en";
  const template = TEXTS[lang][key] || TEXTS.es[key] || key;
  return vars ? template.replace(/\{(\w+)\}/g, (_, k) => String(vars[k])) : template;
}

// ---- 3. collections and lists ---------------------------------------------------------------------------------

// What each archive.org collection is in Kino. An item lists many collections (favorites, curators...): the first
// one known here decides; an item of none of them (the person's extra collection) is music.
const KIND_OF = { netlabels: "music", "78rpm": "music", etree: "music", librivoxaudio: "podcast", oldtimeradio: "podcast" };

function kindOf(collections) {
  for (const c of [].concat(collections || [])) if (KIND_OF[c]) return KIND_OF[c];
  return "music";
}

// etree items have mediatype "etree", not "audio"; "collection" items (a band's page) are not playable.
const MEDIA = "mediatype:(audio OR etree)";

function liveShowsOn() {
  return kino.config.get("liveShows") !== false;
}

// LibriVox items carry a language code ("spa", "eng"); the setting narrows only them.
function collectionClause(name) {
  const lang = kino.config.get("bookLang");
  if (name === "librivoxaudio" && lang && lang !== "all") return `(collection:(librivoxaudio) AND language:(${lang}))`;
  return `collection:(${name})`;
}

function allCollections() {
  return Object.keys(KIND_OF).filter((c) => c !== "etree" || liveShowsOn());
}

function within(collections, extra) {
  const scope = "(" + collections.map(collectionClause).join(" OR ") + ") AND " + MEDIA;
  return extra ? `${scope} AND ${extra}` : scope;
}

// A list ref is "<scope>:<order>": "music:top", "books:new", "genre-jazz:top", "extra:new". Home rows, section rows,
// genre tiles and "Ver más" all page through these.
const SCOPES = {
  music: ["netlabels", "78rpm"], netlabels: ["netlabels"], "78rpm": ["78rpm"],
  live: ["etree"], books: ["librivoxaudio"], radio: ["oldtimeradio"],
};
const ORDERS = { top: "downloads desc", new: "addeddate desc" };
// [scope, archive.org subject]. Counts measured 2026-10-06: jazz 49,778; classical 5,553; electronic 13,060; live rock
// 13,020; blues 4,032; radio sci-fi 104; LibriVox poetry 2,834.
const GENRES = {
  jazz: ["music", "jazz"], classical: ["music", "classical"], electronic: ["netlabels", "electronic"],
  liverock: ["live", "rock"], blues: ["music", "blues"], scifi: ["radio", "science fiction"],
  mystery: ["radio", "mystery"], poetry: ["books", "poetry"], children: ["books", "children"],
};

// The person's extra collection: an identifier, or its https://archive.org/details/<id> address.
function collectionId(raw) {
  const s = text(raw);
  const m = /^https:\/\/(?:www\.)?archive\.org\/details\/([A-Za-z0-9._-]{1,100})\/?(?:[?#].*)?$/.exec(s);
  const id = m ? m[1] : s;
  return VALID_ID.test(id) ? id : null;
}

function extraCollection() {
  return collectionId(kino.config.get("extraCollection"));
}

// The query of a list, or null for a ref this plugin does not know or that a setting turned off.
function listQuery(ref) {
  const m = /^([a-z0-9-]+):(top|new)$/.exec(String(ref || ""));
  if (!m) return null;
  const [, scope, order] = m;
  const sort = ORDERS[order];
  if (scope === "extra") {
    const id = extraCollection();
    return id ? { query: `collection:(${id}) AND ${MEDIA}`, sort } : null;
  }
  const genre = scope.startsWith("genre-") ? GENRES[scope.slice(6)] : null;
  const collections = (genre ? SCOPES[genre[0]] : SCOPES[scope] || []).filter((c) => c !== "etree" || liveShowsOn());
  if (!collections.length) return null;
  return { query: within(collections, genre ? `subject:(${genre[1]})` : null), sort };
}

async function listItems(ref, page, rows) {
  const list = listQuery(ref);
  if (!list) throw kino.error("not_found", `unknown list ${String(ref).slice(0, 60)}`);
  return (await searchDocs(list.query, { rows, page, sort: list.sort })).map(toItem);
}

// ---- 4. the tracks of an item ---------------------------------------------------------------------------------

// archive.org keeps one ORIGINAL file per track (FLAC for etree, VBR MP3 for netlabels and LibriVox, 128Kbps MP3 for
// 78rpm) and DERIVATIVES made from it, which name it in `original`. A track is that group; each audio format in it is
// a rendition. [rendition, preference]: inside one rendition the higher preference wins (16-bit FLAC over 24-bit,
// which is huge for a phone).
const RENDITIONS = { "VBR MP3": ["mp3", 250], "MP3": ["mp3", 1], "Ogg Vorbis": ["ogg", 1], "Flac": ["flac", 2], "24bit Flac": ["flac", 1] };

// A file's rendition, or null when it is not audio this plugin plays. archive.org also names MP3s by bitrate ("32Kbps
// MP3" to "320Kbps MP3"): an ORIGINAL is the track's MP3 whatever its bitrate (Dragnet's are 24 and 32 kbps); a
// derivative of 64 kbps or less is the light copy.
function renditionOf(f) {
  if (RENDITIONS[f.format]) return RENDITIONS[f.format];
  const m = /^(\d{2,3})Kbps MP3$/.exec(String(f.format || ""));
  if (!m) return null;
  const kbps = Number(m[1]);
  return f.source !== "original" && kbps <= 64 ? ["light", kbps] : ["mp3", kbps];
}

// A private file (many soundboard recordings keep their FLAC original private) answers 403 to everyone: it still names
// its track and gives it a title, but it is never offered as something to play.
function isPrivate(f) {
  return f.private === true || f.private === "true";
}
const MIMES = { mp3: "audio/mpeg", light: "audio/mpeg", ogg: "audio/ogg", flac: "audio/flac" };

// A file's length: seconds ("240.9") on most originals, "mm:ss" or "h:mm:ss" ("10:40") on derivatives. 0 when unknown.
function seconds(length) {
  const s = text(length);
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(s);
  return m ? Number(m[1] || 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : 0;
}

function baseName(name) {
  return name.slice(name.lastIndexOf("/") + 1);
}

function stem(name) {
  return baseName(name).replace(/\.[A-Za-z0-9]{2,5}$/, "");
}

// The disc of a file: a folder named "CD 2" or "Disc 2", or etree's "d2t05" in the name; else 1.
function discOf(name) {
  const dir = name.includes("/") ? name.slice(0, name.lastIndexOf("/")) : "";
  const folder = /(?:^|\/)(?:cd|dis[ck])[\s_-]*(\d{1,2})(?:\D|$)/i.exec(dir);
  if (folder) return Math.max(1, Number(folder[1]));
  const etree = /d(\d{1,2})t\d{1,3}(?!\d)/i.exec(baseName(name));
  return etree ? Math.max(1, Number(etree[1])) : 1;
}

// "Track 10" after "Track 9": localeCompare cannot be trusted in Kino's engine (README section 6).
function natural(a, b) {
  const x = a.split(/(\d+)/);
  const y = b.split(/(\d+)/);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    if (i % 2 === 1) return Number(x[i]) - Number(y[i]);
    return x[i] < y[i] ? -1 : 1;
  }
  return x.length - y.length;
}

// The groups of an item's files, in play order: by disc, then by the `track` number ("3/15", "03"), then by name.
// Nothing here is localized, so it can be cached (titles are finished per call, in finishTracks).
function tracksOf(files) {
  const list = Array.isArray(files) ? files.filter((f) => f && typeof f.name === "string") : [];
  const byName = new Map(list.map((f) => [f.name, f]));
  // The original a file comes from, following `original` (a 64 kbps copy may be made from a VBR one).
  const rootOf = (f) => {
    let cur = f;
    for (let i = 0; i < 4 && cur.source !== "original" && cur.original && byName.has(cur.original); i++) cur = byName.get(cur.original);
    return cur.source === "original" ? cur.name : cur.original || cur.name;
  };
  const groups = new Map();
  for (const f of list) {
    const r = renditionOf(f);
    if (!r) continue;
    const key = rootOf(f);
    let g = groups.get(key);
    if (!g) {
      g = { key, files: {}, pref: {}, title: "", artist: "", track: 0, secs: 0, disc: discOf(key) };
      groups.set(key, g);
    }
    const [rendition, pref] = r;
    if (!isPrivate(f) && !(g.pref[rendition] >= pref)) {
      g.files[rendition] = f.name;
      g.pref[rendition] = pref;
    }
    if (!g.title) g.title = text(f.title);
    if (!g.artist) g.artist = text(f.artist);
    if (!g.track) g.track = parseInt(text(f.track), 10) > 0 ? parseInt(text(f.track), 10) : 0;
    if (!g.secs) g.secs = seconds(f.length);
  }
  return [...groups.values()]
    .filter((g) => Object.keys(g.files).length)
    .map(({ pref, ...g }) => g)
    .sort((a, b) => a.disc - b.disc || (a.track || 1e9) - (b.track || 1e9) || natural(a.key, b.key));
}

// A title from a file name: "Caruso-AddioAllaMadre.mp3" by Caruso -> "Addio Alla Madre".
function titleFromName(name, creator) {
  let s = stem(name);
  const dash = s.indexOf("-");
  if (dash > 0 && squash(creator) && squash(s.slice(0, dash)) === squash(creator)) s = s.slice(dash + 1);
  s = s.replace(/^\d{1,3}[\s._-]+/, "").replace(/_+/g, " ").replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/([A-Z])([A-Z][a-z])/g, "$1 $2").replace(/\s+/g, " ").trim();
  return s || stem(name);
}

// The tracks as the person reads them, numbered 1, 2, 3 inside each disc. A title that is only the file's stem
// ("wonderland_ch_01") says nothing: an audiobook's becomes "Chapter N"; anything else is rebuilt from the file name,
// where radio shows keep the episode's title ("Forecast 400722 The Lodger"), and a name with no word in it becomes
// "Episode N" or "Track N". When the tracks have more than one artist (a compilation), each title starts with its own.
function finishTracks(groups, kind, creator, book) {
  const artists = new Set(groups.map((g) => squash(g.artist)).filter(Boolean));
  const compilation = kind === "music" && artists.size > 1;
  const perDisc = new Map();
  return groups.map((g) => {
    const number = (perDisc.get(g.disc) || 0) + 1;
    perDisc.set(g.disc, number);
    let title = g.title && squash(g.title) !== squash(stem(g.key)) ? g.title : "";
    if (!title && book) title = t("chapter", { n: number });
    if (!title) {
      const fromName = titleFromName(g.key, creator);
      title = /[A-Za-z\u00C0-\uFFFF]/.test(fromName) ? fromName : t(kind === "podcast" ? "episode" : "track", { n: number });
    }
    const name = title;
    if (compilation && g.artist) title = `${g.artist} — ${title}`;
    return { key: g.key, disc: g.disc, number, title, name, artist: g.artist, secs: g.secs, files: g.files };
  });
}

// An item's metadata, trimmed to what this plugin uses. archive.org answers `{}` for an identifier it does not have.
async function fetchItem(id) {
  const body = await getJson(BASE + "/metadata/" + encodeURIComponent(id));
  if (!body || !body.metadata) throw kino.error("not_found", `archive.org has no item ${id}`);
  const m = body.metadata;
  return {
    id,
    title: text(m.title) || id,
    creator: text(m.creator),
    kind: kindOf(m.collection),
    book: [].concat(m.collection || []).includes("librivoxaudio"),
    collections: [].concat(m.collection || []).filter((c) => typeof c === "string"),
    subjects: [].concat(m.subject || []).filter((x) => typeof x === "string").flatMap((x) => x.split(";")).map((x) => x.trim()).filter(Boolean),
    year: parseInt(text(m.date) || text(m.year), 10) || 0,
    overview: plain(m.description),
    groups: tracksOf(body.files),
    at: Date.now(),
  };
}

// archive.org descriptions are HTML: Kino shows plain text.
function plain(html) {
  return text(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 2000);
}

// ---- 5. metadata cache ----------------------------------------------------------------------------------------

// Opening an album and then playing each track would ask archive.org for the same metadata every time. kino.storage
// keeps it for 24 h (ttlMs: an expired entry is gone by itself). It holds 256 KB in all, so a huge item (a radio show
// of 500 episodes) is simply not cached, and a full storage gives up its oldest album. What is cached has no
// localized text: the person may switch Kino's language tomorrow.
// Versioned: a release that changes what is cached bumps it, and yesterday's entries are simply never read again.
const CACHE_PREFIX = "meta2:";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_ENTRY_MAX = 48 * 1024;

function cacheKeys() {
  return kino.storage.keys().filter((k) => k.startsWith(CACHE_PREFIX));
}

function readCache(id) {
  const raw = kino.storage.get(CACHE_PREFIX + id);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    kino.storage.remove(CACHE_PREFIX + id);
    return null;
  }
}

function evictOldest() {
  let victim = null;
  let oldest = Infinity;
  for (const key of cacheKeys()) {
    let at = 0;
    try {
      at = JSON.parse(kino.storage.get(key) || "{}").at || 0;
    } catch {
      // unreadable: the first to go
    }
    if (at < oldest) {
      oldest = at;
      victim = key;
    }
  }
  if (!victim) return false;
  kino.storage.remove(victim);
  return true;
}

// A cache never fails the call it serves: anything storage refuses is just not cached.
function writeCache(id, item) {
  const raw = JSON.stringify(item);
  if (raw.length > CACHE_ENTRY_MAX) return;
  for (let tries = 0; tries < 20; tries++) {
    try {
      kino.storage.set(CACHE_PREFIX + id, raw, { ttlMs: CACHE_TTL_MS });
      return;
    } catch (e) {
      if (!e || e.code !== "too_large" || !evictOldest()) return;
    }
  }
}

async function itemOf(id) {
  const cached = readCache(id);
  if (cached) return cached;
  const item = await fetchItem(id);
  writeCache(id, item);
  return item;
}

// ---- 6. search ------------------------------------------------------------------------------------------------

// archive.org answers 200 with an error body when the text has a stray / - & ' or a dangling AND/OR/NOT, so only
// letters, digits and apostrophes inside words are kept, and the operator words go.
function cleanText(raw) {
  return String(raw || "")
    .replace(/[^\p{L}\p{M}\p{N}' ]+/gu, " ")
    .replace(/(?<![\p{L}\p{M}\p{N}])'|'(?![\p{L}\p{M}\p{N}])/gu, " ")
    .replace(/(?<![\p{L}\p{M}\p{N}])(and|or|not)(?![\p{L}\p{M}\p{N}])/giu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// One request over every enabled collection, by title and by creator (people search for "Caruso" as often as for an
// album). `type` only orders: Kino derives it from a guess, never filter by it.
export async function search(query) {
  const typed = cleanText(kino.rank.shortQuery(String(query.q || "")));
  if (!typed) return [];
  const titles = [query.q, query.originalTitle].concat(Array.isArray(query.altTitles) ? query.altTitles : []).filter((x) => typeof x === "string" && x.trim());
  const docs = await searchDocs(within(allCollections(), `(title:(${typed}) OR creator:(${typed}))`), { rows: 100 });
  const words = (item) => [item.title, item.artist || ""];
  const items = docs.map(toItem);
  const ranked = kino.rank.sortBySimilarity(kino.rank.filterRelevant(items, titles, words), titles, words);
  if (query.type !== "music" && query.type !== "podcast") return ranked;
  return ranked.filter((i) => i.kind === query.type).concat(ranked.filter((i) => i.kind !== query.type));
}

// ---- 7. home and browse ---------------------------------------------------------------------------------------

const ROW_SIZE = 30;
const PAGE_SIZE = 50;

// One row, or null: a row archive.org fails to answer is logged and left out, never taking the others with it.
async function rowOf(id, ref, title, genre) {
  try {
    const items = await listItems(ref, 1, ROW_SIZE);
    if (!items.length) return null;
    const row = { id, title, ref, items };
    if (genre) row.genre = genre;
    return row;
  } catch (e) {
    kino.log(`row ${id} failed: ${e && e.message}`);
    return null;
  }
}

// Kino allows 6 fetches in flight per plugin: never start more than `limit` at once.
async function mapLimit(list, limit, fn) {
  const out = new Array(list.length);
  let next = 0;
  async function worker() {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
  return out;
}

export async function home() {
  const plan = [];
  const extra = extraCollection();
  if (extra) plan.push(["extra", "extra:new", t("row_extra", { name: extra })]);
  plan.push(["netlabels", "netlabels:top", t("row_netlabels"), "musica"], ["books", "books:top", t("row_books")], ["radio", "radio:top", t("row_radio")]);
  return (await mapLimit(plan, 4, (r) => rowOf(...r))).filter(Boolean);
}

export async function browse(ref, cursor) {
  const page = Math.max(1, parseInt(cursor || "1", 10) || 1);
  const items = await listItems(ref, page, PAGE_SIZE);
  return items.length === PAGE_SIZE ? { items, next: String(page + 1) } : { items };
}

// ---- 8. section and categories --------------------------------------------------------------------------------

// The plugin's own section (a chip on the phone's Inicio, an entry in the TV's sidebar): one tab per kind of audio.
const TABS = {
  music: ["music:top", "music:new", "78rpm:top"],
  live: ["live:top", "live:new"],
  books: ["books:top", "books:new"],
  radio: ["radio:top", "radio:new"],
};

function listTitle(ref) {
  return ref === "78rpm:top" ? t("list_78rpm") : t("list_" + ref.split(":")[1]);
}

// Today's pick: the same all day for everyone, a different one tomorrow (the day number picks it, not chance).
function heroOf(items) {
  const item = items[Math.floor(Date.now() / 86400000) % items.length];
  const hero = { title: item.title, text: item.artist ? t("heroBy", { artist: item.artist }) : t("heroPick") };
  if (item.poster) hero.image = item.poster;
  return hero;
}

export async function section({ tab }) {
  const tabs = Object.keys(TABS).filter((id) => id !== "live" || liveShowsOn()).map((id) => ({ id, label: t("tab_" + id) }));
  const chosen = tabs.some((x) => x.id === tab) ? tab : "music";
  const rows = (await mapLimit(TABS[chosen], 3, (ref) => rowOf(`${chosen}-${ref.replace(":", "-")}`, ref, listTitle(ref)))).filter(Boolean);
  const answer = { tabs, tab: chosen, rows };
  if (rows.length) answer.hero = heroOf(rows[0].items);
  return answer;
}

// Genre tiles in Kino's Categorías. Each is asked for its most played item (its cover is the tile's art); a genre
// with nothing, one archive.org fails to answer, or one a setting switched off is simply not offered.
export async function categories() {
  const tiles = await mapLimit(Object.keys(GENRES), 4, async (id) => {
    const ref = `genre-${id}:top`;
    if (!listQuery(ref)) return null;
    try {
      const [first] = await listItems(ref, 1, 1);
      return first ? { id, title: t("genre_" + id), ref, art: first.poster } : null;
    } catch (e) {
      kino.log(`genre ${id} failed: ${e && e.message}`);
      return null;
    }
  });
  return tiles.filter(Boolean);
}

// ---- 9. episodes and resolve ----------------------------------------------------------------------------------

function itemIdOf(ref) {
  const m = /^item:([A-Za-z0-9._-]{1,100})$/.exec(String(ref || ""));
  return m ? m[1] : null;
}

// "track:<id>/<file>" plays a track in the person's quality; "track:<id>/<file>|<rendition>" is one copy of it.
function trackRefOf(ref) {
  const m = /^track:([A-Za-z0-9._-]{1,100})\/(.+?)(?:\|(mp3|light|ogg|flac))?$/.exec(String(ref || ""));
  return m ? { id: m[1], key: m[2], rendition: m[3] || null } : null;
}

// Kino asks this for every music and podcast item, even a single 78 rpm side: it answers one track.
export async function episodes(ref) {
  const id = itemIdOf(ref);
  if (!id) throw kino.error("not_found", `not an item ref: ${String(ref).slice(0, 80)}`);
  const item = await itemOf(id);
  const tracks = finishTracks(item.groups, item.kind, item.creator, item.book);
  if (!tracks.length) throw kino.error("not_found", `no playable audio in ${id}`, { userMessage: t("noAudio") });
  const series = { title: item.title, poster: poster(id) };
  if (item.overview) series.overview = item.overview;
  if (item.year) series.year = String(item.year);
  return {
    series,
    episodes: tracks.map((tr) => {
      const e = { season: tr.disc, number: tr.number, ref: `track:${id}/${tr.key}`, title: tr.title, still: poster(id) };
      if (tr.secs) e.runtimeMinutes = Math.max(1, Math.round(tr.secs / 60));
      return e;
    }),
  };
}

// The renditions to try, best first, for each quality setting. A missing one falls back to the next.
const QUALITY_ORDER = {
  standard: ["mp3", "ogg", "flac", "light"],
  light: ["light", "mp3", "ogg", "flac"],
  lossless: ["flac", "mp3", "ogg", "light"],
};

// A track in the person's quality, with the other renditions as labelled LAZY copies (apiVersion 6): Kino shows them
// in the player's Servidor menu and resolves one only when it is picked, used as a fallback or chosen for a download.
// A copy's own ref ends in "|<rendition>" and resolves to exactly that file, with no copies of its own.
export async function resolve(ref) {
  const tr = trackRefOf(ref);
  if (!tr) throw kino.error("not_found", `not a track ref: ${String(ref).slice(0, 80)}`);
  const item = await itemOf(tr.id);
  const group = item.groups.find((g) => g.key === tr.key);
  const setting = kino.config.get("quality");
  const order = tr.rendition ? [tr.rendition] : QUALITY_ORDER[setting] || QUALITY_ORDER.standard;
  const rendition = group && order.find((r) => group.files[r]);
  if (!group || !rendition) throw kino.error("not_found", `${tr.id} has no ${tr.rendition || "audio"} for ${tr.key.slice(0, 80)}`, { userMessage: t("gone") });
  // A degraded result the author wants to hear about (telemetry): at most one report per area an hour reaches Kino.
  // Codes only, never what the person plays (the identifier came from their library).
  if (rendition !== order[0]) kino.log.report("quality_fallback", order[0], rendition);
  const stream = { url: downloadUrl(tr.id, group.files[rendition]), mime: MIMES[rendition], label: t("q_" + rendition) };
  if (group.secs) stream.durationMs = Math.round(group.secs * 1000);
  if (!tr.rendition) {
    const others = Object.keys(MIMES).filter((r) => r !== rendition && group.files[r]);
    if (others.length) stream.alternatives = others.map((r) => ({ label: t("q_" + r), ref: `${ref}|${r}` }));
  }
  return stream;
}

// ---- 10. settings form ----------------------------------------------------------------------------------------

// The "Estado" line (a `status` setting): Kino asks it when the form opens and after every action.
export async function settingsStatus() {
  const keys = cacheKeys();
  let chars = 0;
  for (const k of keys) chars += k.length + (kino.storage.get(k) || "").length;
  return { cache: t("cacheStatus", { n: keys.length, kb: Math.ceil(chars / 1024) }) };
}

// The "Vaciar caché" button (an `action` setting). It touches only the cache, never anything else in storage.
export async function action(key) {
  if (key !== "clearCache") throw kino.error("not_found", `unknown action ${String(key).slice(0, 40)}`);
  for (const k of cacheKeys()) kino.storage.remove(k);
  return { message: t("cacheCleared") };
}

// Runs before Kino saves the form: an extra collection must be a real archive.org collection with audio in it.
export async function validateSettings(values) {
  const raw = values && typeof values.extraCollection === "string" ? values.extraCollection.trim() : "";
  if (!raw) return null;
  const id = collectionId(raw);
  if (!id) return { extraCollection: t("badCollection") };
  const docs = await searchDocs(`collection:(${id}) AND ${MEDIA}`, { rows: 1 });
  return docs.length ? null : { extraCollection: t("emptyCollection") };
}

// ---- 11. songs and recipes ------------------------------------------------------------------------------------

// A song is one track of an album, with what a queue and a list need. `title` is the track's own (without a
// compilation's "artist — " prefix); audiobooks never become songs.
export function songsOfItem(item) {
  if (item.book) return [];
  return finishTracks(item.groups, item.kind, item.creator, item.book).map((tr) => {
    const song = {
      ref: `track:${item.id}/${tr.key}`, title: tr.name, artist: tr.artist || item.creator, album: item.title, albumId: item.id,
      secs: tr.secs, kind: item.kind,
    };
    if (item.year) song.year = item.year;
    return song;
  });
}

// A song as a queue entry.
export function entryOf(song) {
  const e = { ref: song.ref, title: song.title, artist: song.artist, still: poster(song.albumId) };
  if (song.secs) e.runtimeMinutes = Math.max(1, Math.round(song.secs / 60));
  return e;
}

// Free text over the music and radio collections (archive.org's text search finds a track by its title; title:(...) does
// not), then the first 8 albums are opened for the tracks that match. Songs by a matching artist come first.
export async function findSongs(text, { limit = 20 } = {}) {
  const typed = cleanText(text);
  if (!typed) return { songs: [], albums: [] };
  const docs = await searchDocs(within(allCollections().filter((c) => c !== "librivoxaudio"), `"${typed}"`), { rows: 8 });
  const opened = await mapLimit(docs.slice(0, 8), 4, async (d) => {
    try {
      return await itemOf(d.identifier);
    } catch (e) {
      kino.log(`album ${d.identifier} failed: ${e && e.message}`);
      return null;
    }
  });
  const words = (x) => [x.title, x.artist || ""];
  const relevant = kino.rank.filterRelevant(opened.filter(Boolean).flatMap(songsOfItem), [typed], words);
  const byArtist = kino.rank.filterRelevant(relevant, [typed], (s) => s.artist);
  const songs = byArtist.concat(relevant.filter((s) => !byArtist.includes(s))).slice(0, limit);
  const albums = kino.rank.filterRelevant(docs.map(toItem), [typed], words);
  return { songs, albums };
}

// A recipe is a search a person (or ClaudIA) can describe: collections from a whitelist, subjects, creators, years.
// Everything that reaches archive.org's query goes through cleanRecipe, the trust boundary.
const RECIPE_COLLECTIONS = ["78rpm", "netlabels", "etree", "oldtimeradio"];

export const STATIONS = {
  jazz78: { recipe: { name: "Jazz 78", collections: ["78rpm"], subjects: ["jazz"], creators: [] }, tag: "JAZZ · 78 RPM", tagEn: "JAZZ · 78 RPM", name: "Jazz de madrugada", nameEn: "Late-night jazz", color: "#1E3A5F" },
  live70: { recipe: { name: "Live 70s", collections: ["etree"], subjects: [], creators: [], yearFrom: 1970, yearTo: 1979 }, tag: "EN VIVO", tagEn: "LIVE", name: "Conciertos de los 70", nameEn: "70s concerts", color: "#6B2E1F" },
  netlabelsWork: { recipe: { name: "Electronic", collections: ["netlabels"], subjects: ["electronic", "ambient"], creators: [] }, tag: "NETLABELS", tagEn: "NETLABELS", name: "Electrónica para trabajar", nameEn: "Electronic to work to", color: "#0F4C4A" },
  radioMystery: { recipe: { name: "Radio", collections: ["oldtimeradio"], subjects: ["mystery", "science fiction"], creators: [] }, tag: "RADIO ANTIGUA", tagEn: "OLD-TIME RADIO", name: "Misterio y ciencia ficción", nameEn: "Mystery and sci-fi", color: "#4A2A5E" },
  classical: { recipe: { name: "Piano", collections: ["78rpm", "netlabels"], subjects: ["piano", "classical"], creators: [] }, tag: "CLÁSICA", tagEn: "CLASSICAL", name: "Piano para leer", nameEn: "Piano to read by", color: "#3E4A1E" },
  latin: { recipe: { name: "Latin", collections: ["78rpm"], subjects: ["bolero", "tango"], creators: [] }, tag: "LATINA", tagEn: "LATIN", name: "Boleros y tangos", nameEn: "Boleros and tangos", color: "#7A4E12" },
};

function allowedRecipeCollections() {
  return RECIPE_COLLECTIONS.filter((c) => c !== "etree" || liveShowsOn());
}

function cleanList(raw, max) {
  const out = [];
  for (const x of Array.isArray(raw) ? raw : []) {
    const c = typeof x === "string" ? cleanText(x).slice(0, 60).trim() : "";
    if (c && !out.includes(c)) out.push(c);
  }
  return out.slice(0, max);
}

function cleanYear(v) {
  const n = typeof v === "number" ? v : parseInt(v, 10);
  return Number.isInteger(n) && n >= 1890 && n <= 2030 ? n : undefined;
}

export function cleanRecipe(raw) {
  if (!raw || typeof raw !== "object") return null;
  const allowed = allowedRecipeCollections();
  const collections = [].concat(Array.isArray(raw.collections) ? raw.collections : []).filter((c, i, a) => allowed.includes(c) && a.indexOf(c) === i);
  if (!collections.length) return null;
  const recipe = { name: typeof raw.name === "string" ? raw.name.replace(/\s+/g, " ").trim().slice(0, 80) : "", collections, subjects: cleanList(raw.subjects, 5), creators: cleanList(raw.creators, 3) };
  let from = cleanYear(raw.yearFrom);
  let to = cleanYear(raw.yearTo);
  if (from !== undefined && to !== undefined && from > to) [from, to] = [to, from];
  if (from !== undefined) recipe.yearFrom = from;
  if (to !== undefined) recipe.yearTo = to;
  return recipe;
}

// The ids of the stations that still have somewhere to look (the live one needs the live-shows setting).
export function stationsAvailable() {
  return Object.keys(STATIONS).filter((id) => cleanRecipe(STATIONS[id].recipe));
}

// The recipe is already clean here; quotes come only from this function, around cleaned words.
export function recipeQuery(raw) {
  const recipe = cleanRecipe(raw); // idempotent; null when nothing searchable is left
  if (!recipe) return null;
  const extra = [];
  const any = (field, list) => list.length && extra.push(`${field}:(${list.map((x) => `"${x}"`).join(" OR ")})`);
  any("subject", recipe.subjects || []);
  any("creator", recipe.creators || []);
  if (recipe.yearFrom || recipe.yearTo) extra.push(`year:[${recipe.yearFrom || 1890} TO ${recipe.yearTo || 2030}]`);
  return within(recipe.collections, extra.join(" AND ") || null);
}

// Songs for a recipe: a few per album (so one album never fills the queue), none in `avoid`. `seed` picks another page
// of results each time. Albums are opened 4 at a time until `count` is reached; 1 search + at most 50 albums.
export async function songsOfRecipe(recipe, { count = 20, avoid = [], seed = 0 } = {}) {
  const r = cleanRecipe(recipe);
  if (!r) return [];
  const query = recipeQuery(r);
  const page = 1 + (Math.floor(Math.abs(Number(seed) || 0)) % 5);
  let docs = await searchDocs(query, { rows: 50, page });
  if (!docs.length && page > 1) docs = await searchDocs(query, { rows: 50, page: 1 }); // narrow recipes have few pages
  const skip = new Set(avoid);
  const songs = [];
  for (let i = 0; i < docs.length && songs.length < count; i += 4) {
    const opened = await mapLimit(docs.slice(i, i + 4), 4, async (d) => {
      try {
        return await itemOf(d.identifier);
      } catch (e) {
        kino.log(`album ${d.identifier} failed: ${e && e.message}`);
        return null;
      }
    });
    for (const item of opened.filter(Boolean)) {
      songs.push(...songsOfItem(item).filter((s) => !skip.has(s.ref)).slice(0, 2));
    }
  }
  return songs.slice(0, count);
}

// "Music like this" without AI: the item's collection, up to 3 of its subjects and its decade.
export function recipeOfItem(item) {
  const allowed = allowedRecipeCollections();
  const recipe = {
    name: String(item.title || "").slice(0, 80),
    collections: (item.collections || []).filter((c) => allowed.includes(c)),
    subjects: cleanList(item.subjects, 3),
    creators: [],
  };
  const year = cleanYear(item.year);
  if (year) {
    recipe.yearFrom = Math.floor(year / 10) * 10;
    recipe.yearTo = recipe.yearFrom + 9;
  }
  return recipe;
}

// ---- 12. ClaudIA ----------------------------------------------------------------------------------------------

// ClaudIA is optional: kino.plugins.call rejects with provider_missing when it is not installed.
const RECIPE_SCHEMA = '{"name":"string","collections":"string[]","subjects":"string[]","creators":"string[]","yearFrom":"number?","yearTo":"number?","explain":"string"}';
const RECIPE_SYSTEM =
  'You build a "recipe" to search free and public-domain audio on archive.org. Allowed collections (use only these): ' +
  '"78rpm" (old 78 rpm records, 1900-1950s), "netlabels" (free netlabel albums, 2000s+, often electronic), ' +
  '"etree" (live concert recordings), "oldtimeradio" (old radio shows). subjects: up to 5 short English archive.org ' +
  'subject words (jazz, blues, tango, bolero, classical, electronic, ambient, rock...). creators: up to 3 names. ' +
  'subjects and creators are ALWAYS English archive.org words, whatever the language of the answer. ' +
  'yearFrom and yearTo are optional. explain (only this field) follows the `language` of the request: one or two sentences for the person.';

export async function askRecipe(request, history) {
  // Privacy: only title and artist of the last 20 songs ever leave the plugin.
  const heard = (Array.isArray(history) ? history : []).slice(0, 20).map((h) => ({ title: String((h && h.title) || ""), artist: String((h && h.artist) || "") }));
  const prompt = `Request: ${String(request || "").slice(0, 300)}` + (heard.length ? `\nRecently played: ${JSON.stringify(heard)}` : "");
  const language = String(kino.lang || "").toLowerCase().startsWith("es") ? "es" : "en";
  const res = await kino.plugins.call("claudia", "askJson", { prompt, system: RECIPE_SYSTEM, schema: RECIPE_SCHEMA, language, maxTokens: 400 });
  let raw;
  try {
    raw = JSON.parse(res && res.json);
  } catch (e) {
    return null;
  }
  const recipe = cleanRecipe(raw);
  if (!recipe) return null;
  const explain = String((raw && raw.explain) || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 300);
  return { recipe, explain };
}

export function aiFailure(e) {
  return e && e.code === "provider_missing" ? { toast: t("aiInstall"), install: true } : { toast: t("aiFailed") };
}

// ---------- 13. memory ----------
// What the person leaves behind: what they played, what they love, the queue in progress and their radio. Four keys, none
// with the cache's prefix, so clearing the cache never touches them. Every write goes through safeSet and never throws.
const HIST_KEY = "hist1";
const FAV_KEY = "fav1";
const SESS_KEY = "sess1";
const RADIO_KEY = "radio1";
const HIST_MAX = 30;
const FAV_SONGS_MAX = 300;
const FAV_ALBUMS_MAX = 100;
const SONG_FIELDS = ["ref", "title", "artist", "album", "albumId", "year", "secs", "kind"];

function pick(o, fields) {
  const out = {};
  for (const f of fields) if (o && o[f] !== undefined) out[f] = o[f];
  return out;
}

function readJson(key) {
  try {
    return JSON.parse(kino.storage.get(key));
  } catch {
    return null;
  }
}

// The cache is the first to give way: a full storage frees its oldest album, and if nothing fits it, nothing is saved.
export function safeSet(key, value) {
  let raw;
  try {
    raw = JSON.stringify(value);
  } catch {
    return false;
  }
  for (let tries = 0; tries < 200; tries++) {
    try {
      kino.storage.set(key, raw);
      return true;
    } catch (e) {
      try {
        if (!e || e.code !== "too_large" || !evictOldest()) return false;
      } catch {
        return false;
      }
    }
  }
  return false;
}

export function historyList() {
  const h = readJson(HIST_KEY);
  return Array.isArray(h) ? h.filter((x) => x && typeof x.ref === "string") : [];
}

export function recordPlayed(entry) {
  if (!entry || !entry.ref) return;
  const e = pick(entry, ["ref", "title", "artist"]);
  safeSet(HIST_KEY, [e, ...historyList().filter((x) => x && x.ref !== e.ref)].slice(0, HIST_MAX));
}

function favData() {
  const f = readJson(FAV_KEY) || {};
  const ok = (list, k) => (Array.isArray(list) ? list.filter((x) => x && typeof x[k] === "string") : []);
  return { songs: ok(f.songs, "ref"), albums: ok(f.albums, "albumId") };
}

export function favList() {
  return favData();
}

export function isFav(ref) {
  const f = favData();
  return f.songs.some((s) => s.ref === ref) || f.albums.some((a) => "item:" + a.albumId === ref);
}

export function favAdd(item) {
  if (!item) return;
  const f = favData();
  if (item.ref) {
    const s = pick(item, SONG_FIELDS);
    f.songs = [s, ...f.songs.filter((x) => x.ref !== s.ref)].slice(0, FAV_SONGS_MAX);
  } else if (item.albumId) {
    const a = pick(item, ["albumId", "album", "artist"]);
    f.albums = [a, ...f.albums.filter((x) => x.albumId !== a.albumId)].slice(0, FAV_ALBUMS_MAX);
  } else return;
  safeSet(FAV_KEY, f);
}

export function favRemove(ref) {
  const f = favData();
  f.songs = f.songs.filter((s) => s.ref !== ref);
  f.albums = f.albums.filter((a) => "item:" + a.albumId !== ref);
  safeSet(FAV_KEY, f);
}

export function startSession(s) {
  if (!s) return;
  const out = { kind: s.kind, refs: Array.isArray(s.refs) ? s.refs : [], pending: (Array.isArray(s.pending) ? s.pending : []).map((x) => pick(x, SONG_FIELDS)), at: s.at };
  if (s.recipe) out.recipe = s.recipe;
  safeSet(SESS_KEY, out);
}

export function readSession() {
  const s = readJson(SESS_KEY);
  return s && typeof s === "object" && Array.isArray(s.refs) ? s : null;
}

export function myRadio() {
  const r = readJson(RADIO_KEY);
  return r && typeof r === "object" && r.recipe ? r : null;
}

export function saveMyRadio(r) {
  if (!r) return;
  safeSet(RADIO_KEY, { recipe: r.recipe, explain: r.explain, at: r.at });
}

// ---- 14. queue ------------------------------------------------------------------------------------------------

const UPNEXT_MAX = 50;
const REFS_MAX = 200;

const baseRef = (ref) => {
  const t = trackRefOf(ref);
  return t ? `track:${t.id}/${t.key}` : String(ref || "");
};

// What plays when the queue runs out. The saved session counts only when `current` is one of its tracks, so yesterday's
// radio never comes back on its own. Never calls the AI.
export async function upNext({ current, queue } = {}) {
  try {
    const ref = baseRef(current && current.ref);
    const s = readSession();
    const mine = s && s.refs.includes(ref);
    const deliver = (songs, session) => {
      session.refs = [...session.refs, ...songs.map((x) => x.ref)].slice(-REFS_MAX);
      startSession(session);
      return { tracks: songs.map(entryOf) };
    };
    const heard = historyList().map((h) => h.ref);
    if (mine && s.pending.length) {
      const take = s.pending.slice(0, UPNEXT_MAX);
      return deliver(take, { ...s, pending: s.pending.slice(UPNEXT_MAX) });
    }
    if (mine && s.kind === "mix") return { tracks: [] };
    if (mine && s.kind === "radio") {
      const songs = await songsOfRecipe(s.recipe, { count: 20, avoid: [...s.refs, ...heard], seed: s.refs.length });
      return songs.length ? deliver(songs.slice(0, UPNEXT_MAX), s) : { tracks: [] };
    }
    const t = trackRefOf(ref);
    if (!t) return { tracks: [] };
    const item = await itemOf(t.id);
    if (item.book || item.kind === "podcast") return { tracks: [] };
    if (kino.config.get("autoplay") === false) return { tracks: [] };
    const recipe = recipeOfItem(item);
    const songs = await songsOfRecipe(recipe, { count: 20, avoid: [ref, ...heard] });
    if (!songs.length) return { tracks: [] };
    return deliver(songs.slice(0, UPNEXT_MAX), { kind: "radio", refs: [ref], pending: [], recipe: cleanRecipe(recipe), at: Date.now() });
  } catch (e) {
    kino.log(`upNext failed: ${e && e.message}`);
    return { tracks: [] };
  }
}

// Only a changed track matters, and only music goes into the history. Never throws.
export async function playerEvent(event) {
  try {
    const track = event && event.type === "trackChanged" ? event.track : null;
    const t = track && trackRefOf(track.ref);
    if (!t) return null;
    const item = await itemOf(t.id);
    if (item.kind === "music" && !item.book) recordPlayed({ ref: baseRef(track.ref), title: track.title, artist: track.artist });
  } catch (e) {
    kino.log(`playerEvent failed: ${e && e.message}`);
  }
  return null;
}

// ---- 15. screen -----------------------------------------------------------------------------------------------
// `screen()` only draws the state; everything that loads or asks runs in `screenEvent`. The AI is used only inside a press.
// State: { tab: "home"|"stations"|"books"|"mine", home?, results?, ai?, error? } (Kino keeps at most 64 KB of it).
const CLAUDIA = "xuper-plugin/kino-plugin-claudia";
const DAY_MS = 86400000;
const tw = (es, en, k = "text") => ({ [k]: es, [k + "En"]: en });
const tt = (key) => tw(TEXTS.es[key], TEXTS.en[key]); // a toast in both languages
const SIZES = [16, 24, 32, 40, 48, 64, 80, 96, 120, 160, 200, 240, 320, 400, 480, 560, 640];
const SPACES = [0, 4, 8, 12, 16, 24, 32, 48];
const snap = (n) => SIZES.find((x) => x >= n) || SIZES[SIZES.length - 1];
const sp = (n) => SPACES.find((x) => x >= n) ?? 48;
const dp = (v) => Math.min(400, Math.max(0, Math.round(Number(v)) || 0));
const FILL = { top: 0, left: 0, right: 0, bottom: 0 };

// Kino colours are roles, never hex: each station's colour travels as a 8x8 solid PNG (made once from STATIONS' colours).
const STATION_ART = {
  "#1E3A5F": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOQs4rHihiGlgQA0IctwSpUUbUAAAAASUVORK5CYII=",
  "#6B2E1F": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPI1pPHihiGlgQADNYuAQ3e6esAAAAASUVORK5CYII=",
  "#0F4C4A": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPg9/HCihiGlgQAD/gpQTHOUPMAAAAASUVORK5CYII=",
  "#4A2A5E": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGPw0orDihiGlgQAfvQ0gdPq/nIAAAAASUVORK5CYII=",
  "#3E4A1E": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOw85LDihiGlgQAP7gpgVPrJxEAAAAASUVORK5CYII=",
  "#7A4E12": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGOo8hPCihiGlgQAZgM2gVMuf8YAAAAASUVORK5CYII=",
};

function look(c) {
  const insets = c.insets && typeof c.insets === "object" ? c.insets : {};
  const caps = Array.isArray(c.caps) ? c.caps : [];
  const tv = c.device === "tv";
  return { tv, focus: tv && caps.includes("focusDetails"), immersive: caps.includes("immersive") && !tv, top: dp(insets.top) };
}

// ---- what a screen press loads ----
function dayStation() {
  const ids = stationsAvailable();
  return ids.length ? ids[Math.floor(Date.now() / DAY_MS) % ids.length] : null;
}

const songOf = (s) => pick(s, SONG_FIELDS);
const albumOf = (a) => ({ id: a.id, title: String(a.title || "").slice(0, 80), artist: String(a.artist || "").slice(0, 60) });
const typedText = (e) => String(e.value || e.arg || (e.state && e.state.inputs && e.state.inputs.q) || "").replace(/\s+/g, " ").trim().slice(0, 200);
const installedOf = (e) => !!(e.installed && e.installed[CLAUDIA]);
const installAnswer = () => ({ go: { installPlugin: { repo: CLAUDIA } } });
const RADIO_ASK = "Build my personal radio from what I have listened to recently.";

// Without history, the most played albums of the music list: one song each.
async function topSongs(n) {
  const items = await listItems("music:top", 1, 6);
  const opened = await mapLimit(items, 3, async (it) => {
    try {
      return songsOfItem(await itemOf(it.id))[0] || null;
    } catch (e) {
      return null;
    }
  });
  return opened.filter(Boolean).slice(0, n);
}

function radioCard(mine, id) {
  if (mine) {
    const r = mine.recipe;
    const name = r.name || "";
    return { mine: true, ...tw(name || "Tu radio personal", name || "Your personal radio", "name"), ...tw(mine.explain || "Hecha con lo que escuchas. No se acaba.", mine.explain || "Made from what you listen to. It never ends.", "sub") };
  }
  const s = STATIONS[id];
  return { id, name: s.name, nameEn: s.nameEn, sub: "Radio del día. No se acaba.", subEn: "Radio of the day. It never ends." };
}

// "Tu radio" comes from the saved recipe (no AI here) or the station of the day; "Canciones para ti" from that recipe.
async function loadHome() {
  const mine = myRadio();
  const id = dayStation();
  const recipe = mine ? mine.recipe : id ? STATIONS[id].recipe : null;
  let songs = [];
  let failed = false;
  try {
    if (recipe) songs = await songsOfRecipe(recipe, { count: 4 });
  } catch (e) {
    kino.log(`home recipe failed: ${e && e.message}`);
  }
  if (!songs.length) {
    try {
      songs = await topSongs(4);
    } catch (e) {
      kino.log(`home top failed: ${e && e.message}`);
      failed = true;
    }
  }
  if (failed && !songs.length) throw new Error("home failed");
  return { radio: mine || id ? radioCard(mine, id) : null, songs: songs.slice(0, 4).map(songOf) };
}

async function openHome(state) {
  try {
    return { state: { tab: state.tab || "home", home: await loadHome(), error: false } };
  } catch (e) {
    kino.log(`home failed: ${e && e.message}`);
    return { state: { tab: state.tab || "home", home: null, error: true } };
  }
}

async function runSearch(text, toast) {
  const answer = (results) => ({ state: { tab: "home", results, ai: null, error: false }, ...(toast ? { toast } : {}) });
  try {
    const found = await findSongs(text, { limit: 20 });
    return answer({ q: text, songs: found.songs.map(songOf), albums: found.albums.slice(0, 8).map(albumOf) });
  } catch (e) {
    kino.log(`search failed: ${e && e.message}`);
    return answer({ q: text, failed: true, songs: [], albums: [] });
  }
}

// go.play's `id` only takes A-Za-z0-9._~- (a track ref has ":" and "/"), so the album's id goes there.
const playOf = (song) => ({ go: { play: { ref: song.ref, kind: song.kind || "music", ...(song.albumId ? { id: song.albumId } : {}), title: song.title } } });

// The session `upNext` reads when the queue runs out: the played song first, then the rest as `pending`.
function playSongs(kind, songs, recipe) {
  const list = songs.slice(0, 30);
  startSession({ kind, refs: list.map((s) => s.ref), pending: list.slice(1), at: Date.now(), ...(recipe ? { recipe } : {}) });
  return playOf(list[0]);
}

async function playRecipe(recipe, toast, first) {
  let songs = [];
  try {
    songs = await songsOfRecipe(recipe, { count: 8, avoid: first ? [first.ref] : [] });
  } catch (e) {
    kino.log(`radio failed: ${e && e.message}`);
  }
  if (first) songs = [first, ...songs];
  const clean = cleanRecipe(recipe);
  if (!songs.length || !clean) return { toast: tt("noMusic") };
  return { ...playSongs("radio", songs, clean), ...(toast ? { toast } : {}) };
}

function songIn(state, ref) {
  const saved = favList().songs.find((x) => x.ref === ref);
  if (saved) return saved;
  for (const k of ["home", "results", "ai"]) {
    const s = state[k] && Array.isArray(state[k].songs) && state[k].songs.find((x) => x.ref === ref);
    if (s) return s;
  }
  return null;
}

// The recipe of "Tu radio" for a press: the saved one under a day old, else ClaudIA (only here), else the old one or the day's station.
async function radioRecipeNow(installed) {
  const saved = myRadio();
  if (saved && Date.now() - saved.at < DAY_MS) return { recipe: saved.recipe };
  let toast;
  if (installed && historyList().length) {
    try {
      const got = await askRecipe(RADIO_ASK, historyList());
      if (got) {
        const mine = { recipe: got.recipe, explain: got.explain, at: Date.now() };
        saveMyRadio(mine);
        return { recipe: got.recipe, card: radioCard(mine) };
      }
    } catch (e) {
      toast = aiFailure(e).toast;
    }
  }
  const id = dayStation();
  return { recipe: (saved && saved.recipe) || (id && STATIONS[id].recipe), toast: toast && { text: toast, textEn: toast } };
}

const SCREEN_TABS = ["home", "stations", "books", "mine"];

// Audiolibros: three of the plugin's own lists as Kino title rows. Loaded only in a tab press, never with the AI.
const BOOK_ROWS = [
  ["books:top", "Audiolibros más escuchados", "Most listened audiobooks"],
  ["books:new", "Audiolibros nuevos", "New audiobooks"],
  ["radio:top", "Radio antigua", "Old-time radio"],
];

async function loadBooks() {
  const rows = (await mapLimit(BOOK_ROWS, 3, async ([ref, title, titleEn]) => {
    try {
      const items = (await listItems(ref, 1, 12)).map((i) => pick(i, ["id", "ref", "title", "kind", "poster"]));
      return items.length ? { ref, title, titleEn, items } : null;
    } catch (err) {
      kino.log(`books ${ref} failed: ${err && err.message}`);
      return null;
    }
  })).filter(Boolean);
  return { state: { tab: "books", results: null, ai: null, books: rows.length ? rows : null, booksError: !rows.length } };
}

const BUSY_EVENTS = ["search", "ask", "tab", "station", "myRadio", "songRadio"];

// The events that do network work: whatever they answer (even nothing) hides the skeleton their press showed.
export async function screenEvent(ev) {
  const name = ev && ev.name;
  if (!BUSY_EVENTS.includes(name)) return handleEvent(ev);
  let r = null;
  try {
    r = await handleEvent(ev);
  } catch (err) {
    kino.log(`${name} failed: ${err && err.message}`);
  }
  return { ...(r || {}), ui: LOADED };
}

async function handleEvent(ev) {
  const e = ev && typeof ev === "object" ? ev : {};
  const state = e.state || {};
  switch (e.name) {
    case "open":
    case "retry":
      return openHome(state);
    case "tab": {
      const id = e.arg || e.value;
      if (!SCREEN_TABS.includes(id)) return null;
      return id === "books" && !state.books ? loadBooks() : { state: { tab: id, results: null, ai: null } };
    }
    case "search": {
      const text = typedText(e);
      return text ? runSearch(text) : { toast: tt("typeSomething") };
    }
    case "ask": {
      const text = typedText(e);
      if (!text) return { toast: tt("typeSomething") };
      if (!installedOf(e)) return installAnswer();
      let got = null;
      let failure = null;
      try {
        got = await askRecipe(text, []); // the listening history is only for "Tu radio"
      } catch (err) {
        failure = aiFailure(err);
      }
      if (failure && failure.install) return installAnswer();
      const toast = () => { const m = failure ? failure.toast : t("aiFailed"); return { text: m, textEn: m }; };
      if (!got) return runSearch(text, toast());
      let songs = [];
      try {
        songs = await songsOfRecipe(got.recipe, { count: 8 });
      } catch (err) {
        kino.log(`ai songs failed: ${err && err.message}`);
      }
      if (!songs.length) return runSearch(text, tt("aiNoMusic"));
      const answer = { state: { tab: "home", results: null, error: false, ai: { q: text, explain: got.explain, recipe: got.recipe, songs: songs.map(songOf) } } };
      if ((e.caps || []).includes("doorStream")) {
        const r = got.recipe;
        const prompt = `Explain in one or two short sentences, in the person's language, why this music fits the request "${text.slice(0, 300)}". Recipe: ${JSON.stringify({ name: r.name, collections: r.collections, subjects: r.subjects, creators: r.creators, yearFrom: r.yearFrom, yearTo: r.yearTo })}`;
        answer.stream = { key: "aiText", door: { alias: "claudia", call: "askStream", arg: { prompt } }, done: "askDone" };
      }
      return answer;
    }
    case "askDone": {
      const d = e.arg || e.value || {};
      const said = d && !d.error && typeof d.text === "string" ? d.text.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 300) : "";
      return said && state.ai ? { state: { ai: { ...state.ai, explain: said } } } : null;
    }
    case "playSong": {
      const [list, i] = typeof e.arg === "string" ? e.arg.split(":") : [(e.arg || {}).list, (e.arg || {}).i]; // "home:2" from a tile, {list, i} too
      const songs = list === "fav" ? favList().songs : (state[list] && state[list].songs) || [];
      return songs[i] ? playSongs("list", songs.slice(i)) : null;
    }
    case "playMix":
    case "radioMix": {
      const ai = state.ai;
      if (!ai || !ai.songs.length) return null;
      return e.name === "playMix" ? playSongs("mix", ai.songs) : playSongs("radio", ai.songs, cleanRecipe(ai.recipe));
    }
    case "myRadio": {
      const { recipe, toast, card } = await radioRecipeNow(installedOf(e));
      if (!recipe) return { toast: tt("noMusic") };
      const played = await playRecipe(recipe, toast);
      return card ? { ...played, state: { home: { ...(state.home || { songs: [] }), radio: card } } } : played; // the card says what plays
    }
    case "renewRadio": {
      if (!installedOf(e)) return installAnswer();
      try {
        const got = await askRecipe(RADIO_ASK, historyList());
        if (!got) return { toast: { text: t("aiFailed"), textEn: t("aiFailed") } };
        saveMyRadio({ recipe: got.recipe, explain: got.explain, at: Date.now() });
        return { state: { home: { ...(state.home || { songs: [] }), radio: radioCard({ recipe: got.recipe, explain: got.explain }) } }, toast: tt("renewed") };
      } catch (err) {
        const f = aiFailure(err);
        return f.install ? installAnswer() : { toast: { text: f.toast, textEn: f.toast } };
      }
    }
    case "station": {
      const s = STATIONS[e.arg];
      return s ? playRecipe(s.recipe) : null;
    }
    case "songMenu": {
      const song = songIn(state, e.arg);
      if (!song) return null;
      const saved = isFav(song.ref);
      return { menu: { title: String(song.title || "").slice(0, 60), items: [
        saved ? { ...tw("Quitar de Mi música", "Remove from My music", "label"), icon: "delete", onTap: { event: "unfav", arg: song.ref } } : { ...tw("Guardar en Mi música", "Save to My music", "label"), icon: "heart", onTap: { event: "fav", arg: song.ref } },
        { ...tw("Ir al disco", "Go to the album", "label"), icon: "music", onTap: { event: "album", arg: song.albumId } },
        ...(song.albumId && !isFav("item:" + song.albumId) ? [{ ...tw("Guardar disco", "Save album", "label"), icon: "heart", onTap: { event: "favAlbum", arg: song.ref } }] : []),
        { ...tw("Radio de esta canción", "Radio from this song", "label"), icon: "bolt", onTap: press("songRadio", song.ref) },
      ] } };
    }
    case "pinYes":
    case "pinNo":
      safeSet(PIN_KEY, 1);
      return e.name === "pinYes" ? { state: { pinRev: 1 }, go: { addShortcut: true } } : { state: { pinRev: 1 } };
    case "fav":
    case "unfav": {
      const song = songIn(state, e.arg);
      if (e.name === "fav" && song) favAdd(song);
      else if (e.name === "unfav") favRemove(e.arg);
      else return null;
      return { state: { favRev: (state.favRev || 0) + 1 }, toast: tt(e.name === "fav" ? "faved" : "unfaved") }; // the patch makes Kino draw again
    }
    case "favAlbum": {
      const song = songIn(state, e.arg);
      if (!song || !song.albumId) return null;
      favAdd({ albumId: song.albumId, album: song.album, artist: song.artist });
      return { state: { favRev: (state.favRev || 0) + 1 }, toast: tt("albumFaved") };
    }
    case "album": {
      if (typeof e.arg !== "string" || !VALID_ID.test(e.arg)) return null;
      const known = ["home", "results", "ai"].map((k) => state[k] && state[k].songs).flat().concat(favList().songs).find((x) => x && x.albumId === e.arg);
      return { go: { title: { ref: "item:" + e.arg, kind: (known && known.kind) || "music" } } };
    }
    case "songRadio": {
      const song = songIn(state, e.arg);
      if (!song) return null;
      try {
        return await playRecipe(recipeOfItem(await itemOf(song.albumId)), null, song);
      } catch (err) {
        kino.log(`songRadio failed: ${err && err.message}`);
        return { toast: tt("noMusic") };
      }
    }
    default:
      return null;
  }
}

// ---- drawing ----
const BUSY = [{ show: "busy" }, { hide: "body" }];
const LOADED = [{ hide: "busy" }, { show: "body" }];
const busyNode = () => ({ type: "Column", key: "busy", hidden: true, gap: 12, children: [
  { type: "Skeleton", key: "skBusy1", shape: "block", height: 120 },
  { type: "Skeleton", key: "skBusy2", shape: "line", lines: 2 },
  { type: "Skeleton", key: "skBusy3", shape: "line", lines: 2 },
] });
const press = (event, arg) => ({ ui: BUSY, event, ...(arg !== undefined ? { arg } : {}) });
const skeletons = () => ({ type: "Column", key: "skeleton", gap: 12, children: [
  { type: "Skeleton", key: "skRadio", shape: "block", height: 120 },
  { type: "Skeleton", key: "skStations", shape: "block", height: 96 },
  { type: "Skeleton", key: "skLine1", shape: "line", lines: 2 },
  { type: "Skeleton", key: "skLine2", shape: "line", lines: 2 },
  { type: "Skeleton", key: "skLine3", shape: "line", lines: 2 },
] });

const heading = (key, es, en) => ({ type: "Text", key, style: "h5", bold: true, ...tw(es, en) });

const clock = (secs) => (secs ? `${Math.floor(secs / 60)}:${String(Math.floor(secs % 60)).padStart(2, "0")}` : "");

// On a TV a row of songs is a row of Kino title cards (D-pad friendly); a long press opens the song's menu.
function songCards(list, songs, L) {
  return [{ type: "SingleChildScrollView", key: `${list}-cards`, direction: "horizontal", gap: 16, children: songs.map((s, i) => ({
    type: "titleCard", key: `${list}-card-${i}`, size: "medium",
    item: { id: VALID_ID.test(s.albumId || "") ? s.albumId : `song${i}`, ref: s.ref, title: s.title, kind: "music", ...(s.albumId ? { poster: poster(s.albumId) } : {}) },
    onTap: { event: "playSong", arg: `${list}:${i}` }, onLongPress: { event: "songMenu", arg: s.ref },
    ...(L.focus ? { focusData: { ...tw(s.title, s.title, "title"), ...tw([s.artist, s.album].filter(Boolean).join(" · "), [s.artist, s.album].filter(Boolean).join(" · "), "subtitle") } } : {}),
  })) }];
}

function songRows(list, songs, L = {}, remove = false) {
  if (L.tv) return songCards(list, songs, L);
  return songs.map((s, i) => ({ type: "Row", key: `${list}-${i}`, crossAxisAlignment: "center", children: [
    { type: "ListTile", key: `${list}-tile-${i}`, flex: 1, title: s.title, subtitle: [s.artist, s.album, s.year].filter(Boolean).join(" · ") || undefined,
      leading: { type: "Icon", key: `${list}-disc-${i}`, name: "music", color: "primary" },
      ...(s.secs ? { trailing: { type: "Text", key: `${list}-len-${i}`, text: clock(s.secs), color: "muted" } } : {}),
      onTap: { event: "playSong", arg: `${list}:${i}` } },
    remove ? { type: "IconButton", key: `${list}-del-${i}`, icon: "delete", ...tw("Quitar de Mi música", "Remove from My music", "labelText"), onPressed: { event: "unfav", arg: s.ref } }
      : { type: "IconButton", key: `${list}-more-${i}`, icon: "more_vert", ...tw("Más opciones", "More options", "labelText"), onPressed: { event: "songMenu", arg: s.ref } },
  ] }));
}

function stationCard(id, L) {
  const s = STATIONS[id];
  return { type: "titleCard", key: "station-" + id, size: "medium", item: { id, ref: "station:" + id, title: s.name, kind: "music", poster: STATION_ART[s.color] },
    onTap: press("station", id),
    ...(L.focus ? { focusData: { ...tw(s.name, s.nameEn, "title"), ...tw(s.tag, s.tagEn, "subtitle") } } : {}) };
}

function stationTile(id, L = {}, grid = false) {
  if (L.tv) return stationCard(id, L);
  const s = STATIONS[id];
  const art = STATION_ART[s.color];
  return { type: "Stack", key: "station-" + id, ...(grid ? {} : { w: 160 }), h: 96, radius: "medium", background: "surfaceVariant", onTap: press("station", id), children: [
    ...(art ? [{ type: "Image", key: "stationArt-" + id, url: art, fit: "cover", h: 96, alt: "", positioned: FILL }] : []),
    { type: "Column", key: "stationText-" + id, gap: 4, positioned: { left: 12, right: 12, bottom: 12 }, children: [
      { type: "Text", key: "stationTag-" + id, style: "label", ...tw(s.tag, s.tagEn) },
      { type: "Text", key: "stationName-" + id, style: "h5", bold: true, maxLines: 2, ...tw(s.name, s.nameEn) },
    ] },
  ] };
}

function radioNode(radio) {
  return { type: "Row", key: "radioCard", gap: 12, crossAxisAlignment: "center", padding: 16, radius: "large", background: "primary", children: [
    { type: "Column", key: "radioText", flex: 1, gap: 4, children: [
      { type: "Text", key: "radioTag", style: "label", bold: true, ...(radio.mine ? tw("TU RADIO · CLAUDIA", "YOUR RADIO · CLAUDIA") : tw("RADIO DEL DÍA", "RADIO OF THE DAY")) },
      { type: "Text", key: "radioName", style: "h4", bold: true, maxLines: 2, ...tw(radio.name, radio.nameEn) },
      { type: "Text", key: "radioSub", style: "caption", maxLines: 2, ...tw(radio.sub, radio.subEn) },
    ] },
    ...(radio.mine ? [{ type: "IconButton", key: "renew", icon: "refresh", ...tw("Renovar mi radio", "Renew my radio", "labelText"), onPressed: "renewRadio" }] : []),
    { type: "IconButton", key: "playRadio", icon: "play", ...tw("Poner mi radio", "Play my radio", "labelText"), onPressed: press("myRadio") },
  ] };
}

function searchNodes(results, L) {
  if (results.failed) return [{ type: "Column", key: "searchFailed", gap: 12, crossAxisAlignment: "center", padding: 16, children: [
    { type: "errorState", key: "searchFailedState", icon: "warning", ...tw("No pudimos buscar", "We could not search", "title"), ...tw("Revisa tu conexión e inténtalo otra vez.", "Check your connection and try again.") },
    { type: "ElevatedButton", key: "searchRetry", icon: "refresh", ...tw("Reintentar", "Try again", "labelText"), onPressed: press("search", results.q) },
  ] }];
  const out = [];
  if (results.songs.length) out.push(heading("songsTitle", "Canciones", "Songs"), ...songRows("results", results.songs, L));
  else if (results.albums.length) out.push({ type: "Text", key: "noSong", color: "muted", ...tw("No encontré esa canción, pero estos discos coinciden:", "I couldn't find that song, but these albums match:") });
  else out.push({ type: "emptyState", key: "noResults", icon: "search", ...tw("Sin resultados", "No results", "title"), ...tw("Prueba con otro título o artista.", "Try another title or artist.") });
  if (results.albums.length) out.push(heading("albumsTitle", "Discos", "Albums"), ...results.albums.map((a, i) => ({
    type: "ListTile", key: "album-" + i, title: a.title, subtitle: a.artist || undefined, leading: { type: "Icon", key: "albumIcon-" + i, name: "music" },
    onTap: { event: "album", arg: a.id } })));
  return out;
}

function aiNodes(ai, L) {
  return [
    { type: "Column", key: "aiCard", gap: 12, padding: 16, radius: "large", background: "primaryContainer", children: [
      { type: "Text", key: "aiTag", style: "label", bold: true, ...tw("CLAUDIA", "CLAUDIA") },
      { type: "Text", key: "aiText", text: ai.explain || "" },
      { type: "Row", key: "aiButtons", gap: 8, children: [
        { type: "ElevatedButton", key: "aiPlay", icon: "play", ...tw("Reproducir", "Play", "labelText"), onPressed: "playMix" },
        { type: "Button", key: "aiRadio", variant: "secondary", icon: "bolt", ...tw("Radio sin fin", "Endless radio", "labelText"), onPressed: "radioMix" },
      ] },
    ] },
    ...songRows("ai", ai.songs, L),
  ];
}

const PIN_KEY = "pin1";
// Once, on a phone: invite the person to pin Archive Music to Android's home screen (go.addShortcut; the launcher confirms).
const askPin = (L) => { if (L.tv) return false; try { return !kino.storage.get(PIN_KEY); } catch { return false; } };
// flat on purpose (a Column, no Card): Kino's node depth is limited
const pinInvite = () => ({ type: "Column", key: "home-pin", background: "surfaceVariant", radius: "large", padding: 16, gap: 12, children: [
  { type: "Row", key: "home-pin-r", crossAxisAlignment: "center", gap: 12, children: [
    { type: "CircleAvatar", key: "home-pin-av", icon: "music", radius: 20, labelText: "Archive Music" },
    { type: "Text", key: "home-pin-h", style: "p", bold: true, flex: 1, ...tw("Agrega Archive Music a tu pantalla de inicio", "Add Archive Music to your home screen") },
  ] },
  { type: "Text", key: "home-pin-s", style: "caption", color: "muted", ...tw("Ábrela de un toque, sin buscarla en Kino.", "Open it with one tap, without looking for it in Kino.") },
  { type: "Row", key: "home-pin-b", fill: true, justify: "end", gap: 8, children: [
    { type: "TextButton", key: "home-pin-no", ...tw("Ahora no", "Not now", "labelText"), onPressed: { event: "pinNo" } },
    { type: "ElevatedButton", key: "home-pin-yes", icon: "add", ...tw("Agregar", "Add", "labelText"), onPressed: { event: "pinYes" } },
  ] },
] });

function homeNodes(state, L) {
  const { home, results, ai } = state;
  if (results || ai) return [
    { type: "TextButton", key: "clear", icon: "close", ...tw("Limpiar", "Clear", "labelText"), onPressed: { event: "tab", arg: "home" } },
    ...(results ? searchNodes(results, L) : aiNodes(ai, L)),
  ];
  if (state.error) return [{ type: "Column", key: "homeFailed", gap: 12, crossAxisAlignment: "center", padding: 16, children: [
    { type: "errorState", key: "homeFailedState", icon: "warning", ...tw("No pudimos cargar", "We could not load this", "title"), ...tw("Revisa tu conexión e inténtalo otra vez.", "Check your connection and try again.") },
    { type: "ElevatedButton", key: "homeRetry", icon: "refresh", ...tw("Reintentar", "Try again", "labelText"), onPressed: "retry" },
  ] }];
  if (!home) return [skeletons()];
  const ids = stationsAvailable();
  return [
    ...(home.radio ? [radioNode(home.radio)] : []),
    ...(ids.length ? [heading("stationsTitle", "Estaciones", "Stations"), { type: "SingleChildScrollView", key: "stationsRow", direction: "horizontal", gap: 12, children: ids.map((id) => stationTile(id, L)) }] : []),
    ...(home.songs.length ? [heading("forYouTitle", "Canciones para ti", "Songs for you"), ...songRows("home", home.songs, L)] : []),
  ];
}

const retryCard = (key, retry) => ({ type: "Column", key, gap: 12, crossAxisAlignment: "center", padding: 16, children: [
  { type: "errorState", key: key + "State", icon: "warning", ...tw("No pudimos cargar", "We could not load this", "title"), ...tw("Revisa tu conexión e inténtalo otra vez.", "Check your connection and try again.") },
  { type: "ElevatedButton", key: key + "Retry", icon: "refresh", ...tw("Reintentar", "Try again", "labelText"), onPressed: retry },
] });

function stationsNodes(L) {
  const ids = stationsAvailable();
  const title = heading("stationsTitle", "Estaciones", "Stations");
  if (!ids.length) return [title, { type: "emptyState", key: "noStations", icon: "info", ...tw("Sin estaciones", "No stations", "title"), ...tw("Activa los conciertos en vivo en los ajustes.", "Turn on live shows in the settings.") }];
  if (L.tv) return [title, { type: "SingleChildScrollView", key: "stationsRow", direction: "horizontal", gap: 16, children: ids.map((id) => stationTile(id, L)) }];
  return [title, { type: "GridView", key: "stationsGrid", columns: { compact: 2, medium: 3, expanded: 4 }, gap: 12, children: ids.map((id) => stationTile(id, L, true)) }];
}

function booksNodes(state) {
  if (state.booksError) return [retryCard("booksFailed", press("tab", "books"))];
  if (!state.books) return [{ type: "Column", key: "booksLoading", gap: 12, children: [
    { type: "Skeleton", key: "skBooks1", shape: "block", height: 160 },
    { type: "Skeleton", key: "skBooks2", shape: "block", height: 160 },
  ] }];
  return state.books.map((r, i) => ({ type: "titleRail", key: "books-" + i, size: { compact: "small", medium: "medium", expanded: "medium" }, ref: r.ref, ...tw(r.title, r.titleEn, "title"), items: r.items }));
}

function mineNodes(L) {
  const { songs, albums } = favList();
  const title = heading("mineTitle", "Mi música", "My music");
  if (!songs.length && !albums.length) return [title, { type: "emptyState", key: "mineEmpty", icon: "heart", ...tw("Aún no guardas música", "You have not saved any music yet", "title"), ...tw("Abre el menú ⋮ de una canción y elige «Guardar en Mi música».", "Open a song's ⋮ menu and choose “Save to My music”.") }];
  return [title,
    ...(songs.length ? [heading("mineSongs", "Canciones", "Songs"), ...songRows("fav", songs, L, true)] : []),
    ...(albums.length ? [heading("mineAlbums", "Discos", "Albums"), ...albums.map((a, i) => ({ type: "Row", key: "favAlbum-" + i, crossAxisAlignment: "center", children: [
      { type: "ListTile", key: "favAlbumTile-" + i, flex: 1, title: a.album || a.albumId, subtitle: a.artist || undefined, leading: { type: "Icon", key: "favAlbumIcon-" + i, name: "music", color: "primary" }, onTap: { event: "album", arg: a.albumId } },
      { type: "IconButton", key: "favAlbumDel-" + i, icon: "delete", ...tw("Quitar de Mi música", "Remove from My music", "labelText"), onPressed: { event: "unfav", arg: "item:" + a.albumId } },
    ] }))] : [])];
}

function hello() {
  const h = new Date().getHours();
  return h < 6 ? ["Buenas noches", "Good night"] : h < 12 ? ["Buenos días", "Good morning"] : h < 19 ? ["Buenas tardes", "Good afternoon"] : ["Buenas noches", "Good evening"];
}

const NAV = [
  { key: "home", icon: "home", ...tw("Inicio", "Home", "label") },
  { key: "stations", icon: "bolt", ...tw("Estaciones", "Stations", "label") },
  { key: "books", icon: "bookmark", ...tw("Audiolibros", "Audiobooks", "label") },
  { key: "mine", icon: "heart", ...tw("Mi música", "My music", "label") },
];

export async function screen(c) {
  const ctx = c && typeof c === "object" ? c : {};
  const state = ctx.state || {};
  const L = look(ctx);
  const tab = SCREEN_TABS.includes(state.tab) ? state.tab : "home";
  const [hi, hiEn] = hello();
  const header = tab !== "home" ? [] : [
    ...(L.immersive ? [{ type: "Row", key: "brand", gap: 8, crossAxisAlignment: "center", children: [
      { type: "Icon", key: "logo", name: "music", color: "primary" },
      { type: "Text", key: "brandName", style: "h4", bold: true, text: "Archive Music" },
    ] }] : []),
    // first card under the brand: once, phone only, only on the loaded Home
    ...(state.home && !state.results && !state.ai && !state.error && askPin(L) ? [pinInvite()] : []),
    { type: "Text", key: "hello", color: "muted", ...tw(hi, hiEn) },
    { type: "Text", key: "title", style: "h2", bold: true, ...tw("¿Qué quieres escuchar?", "What do you want to listen to?") },
    { type: "Row", key: "searchRow", gap: 8, crossAxisAlignment: "center", children: [
      { type: "TextField", key: "q", flex: 1, kind: "search", maxLength: 200, ...tw("Canción, artista o ambiente", "Song, artist or mood", "hintText"), onSubmitted: press("search") },
      { type: "ElevatedButton", key: "ask", icon: "magic", ...tw("IA", "AI", "labelText"), onPressed: press("ask") },
    ] },
  ];
  const body = tab === "home" ? homeNodes(state, L) : tab === "stations" ? stationsNodes(L) : tab === "books" ? booksNodes(state) : mineNodes(L);
  const pad = L.tv ? 48 : 16;
  // Hidden until a press that loads shows it at once (BUSY); every answer of those events hides it again (LOADED).
  const bodyBox = [busyNode(), { type: "Column", key: "body", gap: 12, crossAxisAlignment: "stretch", children: body }];
  const page = { type: "SingleChildScrollView", key: "page", ...(L.tv ? { flex: 1 } : {}), children: [
    { type: "Column", key: "pageBody", gap: 12, crossAxisAlignment: "stretch", padding: { top: L.immersive ? 0 : 8, bottom: 16, start: pad, end: pad }, children: [...(L.immersive ? [{ type: "Spacer", key: "topGap", h: snap(L.top + 8) }] : []), ...header, ...bodyBox] },
  ] };
  // The TV: the sections are tabs in a row on top (the D-pad walks them); nothing is drawn in the close corner. While a card is
  // focused, Kino writes its title and subtitle into the two slots below.
  if (L.tv) return {
    type: "Scaffold",
    body: { type: "Column", key: "tvPage", crossAxisAlignment: "stretch", children: [
      { type: "Row", key: "tvNav", gap: 8, crossAxisAlignment: "center", padding: { top: 8, bottom: 0, start: 48, end: 48 }, children: [
        { type: "Text", key: "tvName", style: "h4", maxLines: 1, text: "Archive Music" },
        { type: "TabBar", key: "tvTabs", flex: 1, divider: false, value: tab, onChanged: press("tab"), tabs: NAV.map((n) => ({ value: n.key, label: n.label, labelEn: n.labelEn })) },
      ] },
      ...(L.focus && tab !== "books" ? [{ type: "Column", key: "tvFocus", padding: { top: 0, bottom: 0, start: 48, end: 48 }, children: [
        { type: "Text", key: "focusTitle", style: "h3", bold: true, maxLines: 1, focusSlot: "title", text: "Archive Music" },
        { type: "Text", key: "focusSub", color: "muted", maxLines: 1, focusSlot: "subtitle", ...tw("Música libre del archivo", "Free music from the archive") },
      ] }] : []),
      page,
    ] },
  };
  return {
    type: "Scaffold",
    ...(L.immersive ? { immersive: true } : { appBar: {
      type: "AppBar", mergeWithKinoBar: true, dense: true, divider: false,
      leading: { type: "IconButton", key: "close", icon: "close", ...tw("Cerrar", "Close", "labelText"), onPressed: { go: { close: true } } },
      ...tw("Archive Music", "Archive Music", "title"),
    } }),
    body: page,
    bottomNavigationBar: { type: "NavigationBar", key: "nav", items: NAV, value: tab, onChanged: press("tab") },
  };
}
