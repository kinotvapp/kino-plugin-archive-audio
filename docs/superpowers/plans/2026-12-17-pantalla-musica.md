# Pantalla propia de Archive Audio — plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.
> En este usuario, Kino se ejecuta con el skill `orquestar`: el líder reparte, el `Implementador` escribe y el líder revisa.

**Goal:** que el plugin `archive-audio` tenga una pantalla propia (mezcla A + B) donde encontrar canciones, con radio sin fin,
estaciones y la IA de ClaudIA como `consumes` opcional.

**Architecture:** todo sigue en un solo `plugin.js`, sin paso de build, porque el plugin es la referencia "copiable". Se agregan
secciones numeradas nuevas:

- 11. canciones y recetas
- 12. ClaudIA
- 13. memoria (historial, favoritos y sesión)
- 14. cola (`upNext`, `playerEvent`)
- 15. pantalla (`screen`, `screenEvent`)

Las pruebas siguen el estilo de `test/*.test.mjs`: el archive.org falso de `test/harness.mjs`, `createKino` del kit (con
`protocol` para el ClaudIA falso y `queue` para la cola) y `checkScreenTree`/`checkScreenAnswer` para la pantalla. Este último
patrón está en `C:\dev\kino-plugin-archive\test\screen.test.mjs`.

**Tech Stack:** JavaScript del motor de Kino (sin Node APIs, sin `setTimeout`) y el kit `sdk/` del repo (apiVersion 39).
Las pruebas corren con `node --test`.

**Spec:** `docs/superpowers/specs/2026-12-17-pantalla-musica-design.md`. El mockup elegido es el artboard «A + B · Mezcla» de
https://claude.ai/artifact/UkxZX3mZeFyRg18WW3o3Qv. El modelo de pantalla a copiar (inmersiva, esqueletos, TV y textos
`text`/`textEn`) es la segunda mitad de `C:\dev\kino-plugin-archive\plugin.js`.

## Global Constraints

- `kino-plugin.json`: `"version": "2.0.0"` y `"apiVersion": 35`.
- Capacidades: las actuales más `"screen"` y `"queue"`.
- `consumes.claudia = { "repo": "xuper-plugin/kino-plugin-claudia", "door": "ai", "calls": ["askJson", "askStream"] }`.
- `"recommends": ["xuper-plugin/kino-plugin-claudia"]`. **Nunca** en `bundles`.
- `askStream` solo si `caps.includes("doorStream")`.
- Solo se habla con `archive.org`/`*.archive.org`. A ClaudIA se le habla solo con `kino.plugins.call` o con `stream.door`.
- La IA se llama **solo** en el `screenEvent` de un toque. Nunca en `open`, `screen`, `upNext`, `playerEvent` ni en un timer.
- Los textos que lee la persona van en `es` y `en`: en `TEXTS` o con `text`/`textEn`. Las frases de error no nombran el
  dominio ni la app.
- La lista blanca de colecciones de una receta es `["78rpm", "netlabels", "etree", "oldtimeradio"]`. `librivoxaudio`
  nunca entra. `etree` sale si `liveShows` está apagado.
- El historial guarda solo pistas de música (`kind === "music"`), como máximo 30.
- `upNext` responde como máximo 50 pistas y nunca llama a la IA.
- Nuevo ajuste: `{ "key": "autoplay", "label": "Al terminar, seguir con música parecida", "labelEn": "When it ends, keep playing similar music", "type": "toggle", "default": true }`.
- Las claves de `kino.storage` son nuevas y versionadas: `hist1`, `fav1`, `sess1`, `radio1`. La caché pasa de `meta1:` a
  `meta2:`, porque el item cacheado gana campos.
- El sandbox no tiene `setTimeout`/`clearTimeout`. Fetch: 6 a la vez y 60 por llamada; usar `mapLimit`.
- Commits como **kinotvapp** (ya configurado en el repo), en la rama `feat/pantalla-musica`, sin coautoría de Claude.

## Review Focus

1. **ClaudIA devuelve basura**: JSON sin campos, colecciones inventadas, comillas o `AND` en los temas, o años al revés. Se
   espera una receta saneada o la búsqueda normal, nunca un error de archive.org. La prueba va en la Task 4.
2. **Una búsqueda sin canciones que coincidan** (solo coincide el disco): debe mostrar los discos y un texto de "no encontré
   esa canción", no una lista vacía muda. La prueba va en la Task 2 y en la Task 7.
3. **`upNext` con una ref que no es de la sesión guardada** (la radio de ayer, y hoy abre un disco desde Kino): nunca vuelve
   la radio vieja. La prueba va en la Task 6.
4. **El almacenamiento se llena** (256 KB) con historial, favoritos y caché: guardar un favorito o el historial nunca rompe
   la llamada, y la caché cede primero. La prueba va en la Task 5.
5. **La persona apaga el permiso de cola** o ClaudIA no está instalada: la pantalla funciona, la radio suena una pista y no
   aparece ningún error. La prueba va en la Task 6 y en la Task 7.

---

### Task 1: manifiesto 2.0.0 y textos base

**Files:**
- Modify: `kino-plugin.json`, `plugin.js` (`TEXTS`)
- Test: `test/manifest.test.mjs` (nuevo)

**Interfaces:**
- Produces: el manifiesto descrito en Global Constraints; `screen: { "label": "Archive Audio", "icon": <el de música de la tabla de iconos de ui.md>, "menuOpens": "screen" }`; las claves nuevas de `TEXTS`, que las tareas siguientes agregan según las necesiten.

- [ ] **Step 1: prueba que falla.** `test("the manifest is 2.0.0 at apiVersion 35 with screen, queue and ClaudIA as an optional door")`:
  - `validateManifest` es ok;
  - `version === "2.0.0"`;
  - `apiVersion === 35`;
  - `capabilities` incluye `screen` y `queue`;
  - `consumes.claudia.calls` es igual a `["askJson","askStream"]`;
  - `recommends` incluye el repo de ClaudIA;
  - `bundles` no está;
  - `settings` tiene `autoplay` con default `true`.
- [ ] **Step 2:** `node --test test/manifest.test.mjs` → FAIL.
- [ ] **Step 3:** editar el manifiesto. Hasta que exista `screen` (Task 7), dejar un `screen()`/`screenEvent()` mínimo que
  devuelva un `Text` para que `sdk/validate.mjs` acepte. La Task 7 los reemplaza.
- [ ] **Step 4:** `node --test test/*.test.mjs` → PASS, con las 50 de antes en verde. Además `node sdk/validate.mjs .` →
  «Kino would accept this plugin».
- [ ] **Step 5:** commit `feat: manifiesto 2.0.0 (apiVersion 35, screen, queue, ClaudIA opcional)`.

### Task 2: buscar canciones

**Files:**
- Modify: `plugin.js`, nueva sección 11 y `fetchItem` (agrega `collections` y `subjects`; `CACHE_PREFIX = "meta2:"`).
- Test: `test/songs.test.mjs`

**Interfaces:**
- Produces:
  - `Song = { ref: "track:<id>/<key>", title, artist, album, albumId, year, secs, kind: "music"|"podcast" }`.
  - `async findSongs(text: string, { limit = 20 } = {}) → { songs: Song[], albums: Item[] }`.
  - `songsOfItem(item) → Song[]`, que reutiliza `finishTracks`.
  - `entryOf(song) → { ref, title, artist, still: poster(albumId), runtimeMinutes? }`, la forma de una pista de cola.

- [ ] **Step 1: pruebas que fallan.**
  - `"a song is found by its title inside an album"`: la búsqueda de texto libre devuelve `NS050`, que tiene la pista
    «Christmas with Mr. Rice». `findSongs("christmas with mr rice")` debe dar `songs[0].title` con esa pista,
    `ref === "track:NS050/<su archivo>"` y `album === "Another Day, Another Way"`.
  - `"an artist search lists that artist's songs first"`.
  - `"no matching track: albums only, songs empty"`.
  - `"it opens at most 8 albums and never more than 6 at once"`: contar las URLs `/metadata/` pedidas.
  - `"the query is free text over the enabled collections, cleaned"`: el `q` empieza con `"` más el texto limpio, y sin
    `etree` cuando `liveShows` está en false.
- [ ] **Step 2:** correr y verificar que FALLA.
- [ ] **Step 3:** implementar.
  - Consulta: `within(colecciones de música y radio, '"' + cleanText(texto) + '"')`.
  - Se abren los primeros 8 discos con `mapLimit(…, 4, itemOf)`.
  - Cada pista se compara con `kino.rank.filterRelevant`/`sortBySimilarity` sobre `[título, artista]`.
  - Un disco cuyo título o artista coincide va en `albums`.
- [ ] **Step 4:** PASS de todo `test/*.test.mjs`.
- [ ] **Step 5:** commit `feat: buscar canciones por nombre dentro de los discos`.

### Task 3: recetas y estaciones

**Files:**
- Modify: `plugin.js`, sección 11
- Test: `test/recipes.test.mjs`

**Interfaces:**
- Produces:
  - `Recipe = { name, collections: string[], subjects: string[], creators: string[], yearFrom?: number, yearTo?: number }`.
  - `STATIONS`: un objeto `{ <id>: { recipe: Recipe, tag, tagEn, name, nameEn, color } }`, con al menos `jazz78`, `live70`,
    `netlabelsWork`, `radioMystery`, `classical` y `latin`. Los colores son los del mockup: `#1E3A5F`, `#6B2E1F`, `#0F4C4A`,
    `#4A2A5E`, `#3E4A1E` y `#7A4E12`.
  - `cleanRecipe(raw: unknown) → Recipe | null`: es la frontera de confianza.
  - `recipeQuery(recipe) → string`.
  - `async songsOfRecipe(recipe, { count = 20, avoid = [] as string[], seed = 0 }) → Song[]`. Toma pocas pistas por disco y
    varía la página según `seed`.
  - `recipeOfItem(item) → Recipe`: la "música parecida" sin IA (colección, hasta 3 `subjects` y la década de `year`).

- [ ] **Step 1: pruebas que fallan.**
  - `cleanRecipe` con `librivoxaudio` y `"foo"` en `collections` solo deja las de la lista blanca.
  - Los `subjects` con `"jazz\" OR x"` quedan limpios con `cleanText`, como máximo 5.
  - Con `yearFrom > yearTo`, los años se invierten. Un año fuera de 1890–2030 se descarta.
  - Sin colecciones válidas → `null`.
  - `recipeQuery` nunca contiene comillas sueltas ni `AND`/`OR` que vengan del texto.
  - `songsOfRecipe` no repite refs de `avoid` y saca como máximo 2 pistas por disco.
  - `recipeOfItem` de un 78 rpm de 1947 con el subject `jazz` da `{collections: ["78rpm"], subjects: ["jazz"], yearFrom: 1940, yearTo: 1949}`.
  - `etree` desaparece de las recetas con `liveShows` en false.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: recetas y estaciones`.

### Task 4: ClaudIA como puerta opcional

**Files:**
- Modify: `plugin.js`, sección 12
- Test: `test/claudia.test.mjs`

**Interfaces:**
- Consumes: `cleanRecipe` y `songsOfRecipe` (Task 3); `historyList()` (Task 5). Si la Task 5 todavía no existe, la prueba pasa
  el historial como argumento.
- Produces:
  - `async askRecipe(request: string, history: {title, artist}[]) → { recipe: Recipe, explain: string } | null`.
    Llama a `kino.plugins.call("claudia", "askJson", { prompt, system, schema, language: es|en, maxTokens ≤ 400 })`. El `schema`
    es el texto de la forma `Recipe` más `explain`.
  - `aiFailure(e) → { toast: string, install?: true }`. Con `provider_missing` da `install`; con `timeout`, `rate_limited`,
    `provider_failed` o cualquier otro error da un toast de `TEXTS`.

- [ ] **Step 1: pruebas que fallan.** Usan `createKino(manifest, { protocol: { call: fake } })`.
  - Una respuesta válida da una receta saneada y el `explain` recortado a 300 caracteres.
  - JSON inválido o una receta que `cleanRecipe` anula → `null`.
  - Sin `protocol`, el kit rechaza con `provider_missing` y `aiFailure` devuelve `install: true`.
  - El `prompt` lleva como máximo 20 canciones del historial y **ningún** campo aparte de `title` y `artist`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: receta con ClaudIA (askJson) y sus errores`.

### Task 5: memoria (historial, favoritos y sesión)

**Files:**
- Modify: `plugin.js`, sección 13
- Test: `test/memory.test.mjs`

**Interfaces:**
- Produces:
  - `recordPlayed(entry: {ref, title, artist})` y `historyList() → {ref,title,artist}[]` (lo más nuevo primero, máx. 30, sin
    duplicados), en la clave `hist1`.
  - `favAdd(item: Song | {albumId, album, artist})`, `favRemove(ref)`, `favList() → {songs: Song[], albums: …[]}` y
    `isFav(ref)`, en la clave `fav1`. Máximo 300 canciones y 100 discos.
  - `Session = { kind: "list"|"mix"|"radio", refs: string[], pending: Song[], recipe?: Recipe, at: number }`.
  - `startSession(s: Session)` y `readSession() → Session | null`, en la clave `sess1`.
  - `myRadio() → { recipe, explain, at } | null` y `saveMyRadio(r)`, en la clave `radio1`.
  - Todas las escrituras usan `safeSet(key, value)`: si `kino.storage` dice `too_large`, primero libera la caché (`evictOldest`)
    y, si igual no entra, no guarda. **Nunca lanzan.**

- [ ] **Step 1: pruebas que fallan.**
  - El historial deduplica, corta en 30 y pone lo más nuevo primero.
  - Favoritos: agregar, quitar e `isFav`, con el tope de cantidad.
  - Con la caché llena hasta el límite del kit, `favAdd` sigue funcionando porque la caché cede (Review Focus 4).
  - `readSession` con JSON roto → `null`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS.
- [ ] **Step 5:** commit `feat: historial, favoritos y sesión en kino.storage`.

### Task 6: la cola (`upNext` y `playerEvent`)

**Files:**
- Modify: `plugin.js`, sección 14
- Test: `test/queue.test.mjs`, con el `queue` de `createKino` (`seed`, `askUpNext`, `events`; GUIDE.md «Music queue»)

**Interfaces:**
- Consumes: las Tasks 2, 3 y 5.
- Produces:
  - `export async function upNext({ current, queue }) → { tracks: Entry[] }`.
  - `export async function playerEvent(event, context)`: con `trackChanged`, si la pista es de música, llama a
    `recordPlayed`; si no, no hace nada.

Regla de `upNext` (la tabla «Qué suena cuando se acaba» del spec):

```
s = readSession(); mine = s && s.refs.includes(current.ref)
if mine and s.pending.length: entregar hasta 50 de pending, pasarlas a s.refs, guardar
elif mine and s.kind == "mix": []
elif mine and s.kind == "radio": songsOfRecipe(s.recipe, avoid: s.refs + historial) → entregar y agregar a s.refs
elif current es capítulo/episodio (kind podcast): []
elif autoplay apagado: []
else: receta = recipeOfItem(itemOf(id de current)); nueva sesión radio {refs:[current.ref, ...entregadas]} → entregar
```

(Una lista que se acabó cae en el último `else`, porque `mine` con `kind: "list"` y nada pendiente sigue igual: música parecida.)

- [ ] **Step 1: pruebas que fallan.** Una por fila del spec:
  - una lista entrega su resto y después música parecida;
  - un disco abierto desde Kino da música parecida al disco;
  - una mezcla para;
  - una radio pide más y no repite;
  - con `autoplay` en false, un disco para;
  - el último capítulo de un audiolibro da `[]`;
  - **una ref ajena a la sesión guardada nunca entrega la radio vieja** (Review Focus 3);
  - con `KINO_QUEUE_REVOKED`/`queueRevoked: true` no se pide nada y no hay errores (Review Focus 5);
  - un `trackChanged` de LibriVox no entra al historial y uno de 78 rpm sí;
  - una respuesta nunca pasa de 50.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS, más `node sdk/run.mjs . upNext "track:NS050/<archivo>"` sin errores.
- [ ] **Step 5:** commit `feat: cola sin fin con upNext e historial`.

### Task 7: la pantalla, inicio y búsqueda

**Files:**
- Modify: `plugin.js`, sección 15 (reemplaza el `screen` mínimo de la Task 1)
- Test: `test/screen.test.mjs` (setup copiado de `C:\dev\kino-plugin-archive\test\screen.test.mjs`)

**Interfaces:**
- Consumes: las Tasks 2 a 6.
- Produces: `screen(ctx)` y `screenEvent(ev)`. El estado es `{ tab: "home"|"stations"|"books"|"mine", home?, results?, ai?, error? }`. Eventos:

| Evento | Qué hace |
| --- | --- |
| `open` | Carga `home` sin IA: «Tu radio» sale de `myRadio()` o de la estación del día; «Canciones para ti», 4 canciones de esa receta o de `music:top` |
| `search` (submit) | `findSongs` |
| `ask` | IA: `askRecipe` más `songsOfRecipe`. Si falla, `findSongs` con el mismo texto y un toast |
| `askDone` | Final del stream |
| `playSong` (arg `{list, i}`) | Sesión `list` con el resto y `go.play` de esa canción |
| `playMix` / `radioMix` | Desde `state.ai`: sesión `mix` o `radio` |
| `myRadio` | Toca la receta guardada si tiene menos de un día; si no, la pide a ClaudIA en este toque. Sin historial o sin ClaudIA, la estación del día |
| `renewRadio` | Pide una receta nueva a ClaudIA |
| `station` (arg id) | Sesión `radio` con esa receta |
| `fav` / `unfav` (arg ref) | Guarda o quita en Mi música |
| `album` (arg albumId) | `go.title { ref: "item:<id>", kind: "music" }` |
| `songRadio` (arg ref) | Sesión `radio` con `recipeOfItem` |
| `tab` (arg id) | Cambia de pestaña |
| `retry` | Vuelve a cargar |

`go.play` usa `{ ref: song.ref, kind: "music", id: song.ref, title: song.title }`. El orden del árbol es el del mockup: cabecera,
campo con el botón IA, tarjeta «Tu radio», fila de estaciones, «Canciones para ti» y la barra de abajo.

Reglas de dibujo:
- Raíz `Scaffold` `immersive` solo si `caps.includes("immersive")`, respetando `insets` y dejando libre la esquina de cerrar de Kino.
- Si no hay `immersive`, un `AppBar` con `mergeWithKinoBar` y `dense`.
- Esqueletos mientras carga; un error con «Reintentar».
- El botón IA se dibuja siempre:
  - sin ClaudIA (`installed["xuper-plugin/kino-plugin-claudia"]` es false), su evento devuelve `go.installPlugin` del repo;
  - con `caps.includes("doorStream")`, `ask` responde con `stream: { key: "aiText", door: { alias: "claudia", call: "askStream", arg: { prompt } }, done: "askDone" }`
    y pide la receta con `askJson` en el mismo toque.

- [ ] **Step 1: pruebas que fallan.** Todas con `dropped` vacío en `checkScreenTree`/`checkScreenAnswer`:
  - esqueletos antes de los datos;
  - inmersiva con `caps` y barra fusionada sin `caps`;
  - `open` arma inicio sin llamar al `protocol` falso (la IA nunca se usa en `open`);
  - `search` muestra canciones y, sin coincidencias, los discos y el texto de "no encontré esa canción" (Review Focus 2);
  - `ask` con un ClaudIA falso muestra la explicación, «Reproducir», «Radio sin fin» y las canciones;
  - `ask` con basura, o sin ClaudIA, cae en la búsqueda normal más un toast, o en `installPlugin` (Review Focus 1 y 5);
  - `playSong` guarda una sesión `list` con el resto y responde `go.play`;
  - `station` guarda una sesión `radio`;
  - todo en `es` y en `en`.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS, más `node sdk/run.mjs . screen` y `--context '{"caps":["immersive"],"insets":{"top":37,"bottom":24,"left":0,"right":0}}'` sin nodos descartados.
- [ ] **Step 5:** commit `feat: pantalla de inicio con búsqueda e IA`.

### Task 8: pestañas Estaciones, Audiolibros y Mi música, y el TV

**Files:**
- Modify: `plugin.js`, sección 15
- Test: `test/screen.test.mjs`

**Interfaces:**
- Consumes: la Task 7.
- Produces:
  - **Estaciones**: la grilla de todas las `STATIONS`.
  - **Audiolibros**: filas `books:top`, `books:new` y `radio:top` con las tarjetas de Kino (`titleRail`).
  - **Mi música**: `favList()`, con quitar; vacía, un estado vacío amable.
  - **TV** (`device === "tv"`): la barra de abajo pasa a pestañas arriba, las filas de estaciones y canciones se arman con
    `titleCard` y `focusData`, y nada se dibuja en la esquina de cerrar.

- [ ] **Step 1: pruebas que fallan.**
  - Cada pestaña se dibuja sin descartes en celular, tableta (`widthClass: "expanded"`) y TV.
  - En el TV hay pestañas arriba y no hay barra abajo.
  - Mi música, vacía y con 2 favoritos, y `unfav` quita.
  - Audiolibros no hace pedidos de la IA.
- [ ] **Step 2:** FAIL.
- [ ] **Step 3:** implementar.
- [ ] **Step 4:** PASS, más `node sdk/run.mjs --device tv . screen`.
- [ ] **Step 5:** commit `feat: estaciones, audiolibros, mi música y TV`.

### Task 9: cierre

**Files:**
- Modify: `README.md` (secciones «What it does», «The screen» y «Settings»; sacar «queue» de «What it does not do» si lo
  menciona) y, si hay tiempo y un dispositivo, `screenshots/`.

- [ ] **Step 1:** actualizar el README a 2.0.0: la pantalla, las canciones, la radio, ClaudIA opcional, `autoplay` y el
  requisito de Kino 0.9.94+.
- [ ] **Step 2:** `node --test test/*.test.mjs` → todo PASS. `node sdk/validate.mjs .` → «Kino would accept this plugin».
- [ ] **Step 3:** probar en vivo con `node sdk/run.mjs . screenEvent open` y `search "body and soul"` contra el archive.org real.
- [ ] **Step 4:** commit `docs: README 2.0.0`. Firmar y publicar **no** son parte de este plan: el usuario lo pide aparte.
