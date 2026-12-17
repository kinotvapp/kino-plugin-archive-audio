# Pantalla propia de Archive Audio (mezcla A + B) — diseño

Fecha: 2026-12-17 · Plugin: `kinotvapp/kino-plugin-archive-audio` (hoy 1.0.0, apiVersion 8)
Mockups: https://claude.ai/artifact/UkxZX3mZeFyRg18WW3o3Qv (artboard «A + B · Mezcla (la elegida)»)

## Intención

El plugin de música de archive.org se ve viejo: usa la sección genérica de Kino (pestañas y filas de carátulas) y las
carátulas de archive.org suelen ser escaneos o fotos borrosas. Queremos:

- que se vea **mucho más moderno**, con una pantalla propia y no la sección genérica;
- que sea **fácil encontrar canciones**, no solo discos;
- que use **la IA de ClaudIA** a través de su puerta `ai`, declarada como `consumes`.

## Metas

1. Una pantalla propia (`screen`) inmersiva en el celular, con el diseño de la mezcla A + B.
2. Buscar **canciones** por su nombre, por artista o describiendo un ánimo, y reproducirlas con un toque.
3. Una **radio sin fin** («Tu radio · ClaudIA») y **estaciones** temáticas que no se cortan al terminar un disco.
4. «Mi música»: canciones y discos guardados por la persona.
5. Se sigue pudiendo usar sin ClaudIA instalada.

## No metas (por ahora)

- Botón propio en el reproductor de música (`playerSlot` con `surfaces: ["music"]`, apiVersion 38). Es una buena segunda fase.
- Widget de inicio (`homeWidget`), panel del reproductor con la cola o letras.
- Pantalla propia de disco o reproductor propio: la página del disco y el reproductor siguen siendo los de Kino.
- Un diseño aparte para el TV: el TV se adapta con valores por tamaño (ver «TV»).

## Anti-metas (fracaso aunque «funcione»)

- La IA vuelve lenta la pantalla: abrirla o tocar una estación no debe esperar a ClaudIA.
- Llamar a la IA por cada canción de la radio.
- Mandar lo que escucha la persona a ClaudIA sin que ella lo pida con un toque.
- Que el plugin se rompa o quede vacío si ClaudIA no está, falla o se demora.

## Restricciones

- **API**: `screen` (14), `consumes` (20), `queue` con `upNext` y `kino.player.queue` (32), `immersive`, `insets` y `caps` (35).
  Se declara **apiVersion 35**, la más baja que trae todo eso (Kino 0.9.94+). `askStream` se usa solo si
  `caps` incluye `"doorStream"` (Kino 0.9.99); si no, se usa `askJson`/`ask`.
- **archive.org**: `title:(…)` no encuentra canciones. La búsqueda de texto libre (`q="nombre de la canción"`) sí encuentra
  el disco que contiene la canción (probado con «Christmas with Mr. Rice» → `NS050`). Para mostrar la canción hay que abrir los
  archivos de ese disco (`itemOf`, que ya tiene caché).
- **Límites de Kino**: 6 fetch a la vez y 60 por llamada (ya existe `mapLimit`); `kino.storage` guarda 256 KB en total;
  el `state` de la pantalla, 64 KB; una llamada dura como máximo 20 s; el sandbox no tiene `setTimeout`.
- **Cola**: `add`, `remove`, `move`, `playAt` y `clear` solo funcionan dentro del toque de la persona **y mientras ya suena
  música del plugin**. Lo único automático es la respuesta de `upNext` (hasta 50 pistas por respuesta).
- **Lo que devuelve la IA no es confiable**: el plugin arma la consulta a archive.org con una lista blanca de campos y limpia
  el texto con `cleanText`. Nunca pega texto de la IA tal cual en la consulta.
- Mantener el resto de lo que ya hace el plugin (search, home, browse, episodes, resolve, download, calidad, caché y ajustes) y
  sus pruebas.

## Enfoques considerados

| | Idea | Contra |
| --- | --- | --- |
| A · Busca y pregunta | Buscador con IA arriba, chips de ánimo, respuesta de ClaudIA y lista de canciones | Al entrar hay poco para escuchar «ya» |
| B · Estaciones primero | Radio de ClaudIA y una grilla de estaciones; buscar es secundario | Encontrar una canción concreta queda escondido |
| C · Carrusel como el de video | Copiar la pantalla de video: carrusel y filas de carátulas | Depende de carátulas que en audio son feas; no ayuda a encontrar canciones |

**Elegida: la mezcla A + B** (el usuario, 2026-12-17). Combina la búsqueda de A con la radio y las estaciones de B, en una
sola pantalla de inicio.

## Diseño

### Manifiesto

- `apiVersion: 35`; versión **2.0.0**.
- Capacidades nuevas: `screen` y `queue`. Se mantienen todas las actuales.
- `screen`: `{ label: "Archive Audio", icon: "music"`, o el más cercano de la tabla de iconos, `menuOpens: "screen" }`.
  La sección (`section`) sigue existiendo para quien tenga las pantallas apagadas (Kino vuelve a la sección).
- `consumes.claudia`: `{ repo: "xuper-plugin/kino-plugin-claudia", door: "ai", calls: ["askJson", "askStream"] }`.
  Solo esas dos.
- `recommends: ["xuper-plugin/kino-plugin-claudia"]`. **No** va en `bundles`: ClaudIA es opcional y la persona decide si la instala.

### La pantalla (ruta `main`), de arriba abajo, como el mockup

1. **Cabecera**: el logo y el nombre; la X de cerrar la dibuja Kino. Debajo, un saludo según la hora y el título
   «¿Qué quieres escuchar?».
2. **Campo de búsqueda** con el botón **IA**.
   - Al enviar el texto: **búsqueda normal**. Texto libre en archive.org sobre las colecciones activas; se abren los
     primeros discos (máx. ~8, con `mapLimit`) y se sacan las **pistas cuyo título se parece** a lo escrito (`squash` y
     `kino.rank`). También salen los discos cuyo título o artista coincide. El resultado es una lista de canciones y, debajo,
     los discos.
   - Al tocar **IA**: ClaudIA convierte el pedido («jazz tranquilo para leer») en una **receta**. Luego se muestran una
     tarjeta con su explicación, el botón «Reproducir» y «Radio sin fin», y la lista de canciones de esa receta.
     Con `askStream` disponible, la explicación aparece en vivo y la receta se pide aparte con `askJson`.
3. **Tu radio · ClaudIA**: una tarjeta turquesa con su nombre y un play.
   - Con historial y ClaudIA: la tarjeta muestra la última receta guardada, que sale al instante de `kino.storage`. La receta
     se renueva **solo al tocar** «Renovar» o el play cuando ya tiene más de un día, y la llamada a ClaudIA ocurre en ese toque.
   - Sin historial o sin ClaudIA: la «Radio del día», una estación elegida por el número del día, como hoy el destacado.
4. **Estaciones**: una fila de tarjetas de colores (nombre en dos líneas y etiqueta pequeña). Son **recetas fijas escritas a
   mano**, sin IA: jazz 78 rpm, conciertos de los 70, electrónica de netlabels, misterio y ciencia ficción de radio antigua,
   clásica, boleros y tangos… «Ver todas» lleva a una ruta con la grilla completa.
5. **Canciones para ti**: 4 pistas. Con historial salen de la receta de tu radio; si no, de lo más escuchado.
   Cada fila tiene un cuadrado de color con un disco dibujado, el título, «artista · colección · año», la duración y un menú
   ⋮ (Guardar, Ir al disco, Radio de esta canción).
6. **Barra de abajo**: Inicio · Estaciones · Audiolibros · Mi música.
   - **Estaciones**: la grilla completa.
   - **Audiolibros**: filas de LibriVox y radio antigua, con las listas que ya existen (`books:*`, `radio:*`).
   - **Mi música**: lo guardado.

### Receta (el corazón de la radio y de la IA)

```
{ name, collections: ["78rpm"|"netlabels"|"etree"|"oldtimeradio"], subjects: string[≤5],
  creators: string[≤5], yearFrom?, yearTo?, explain? }
```

- **Estación fija**: la receta está escrita en el código.
- **ClaudIA**: `askJson` con un `schema` de esa forma, el pedido de la persona y, si es «Tu radio», sus últimas ~20 canciones
  escuchadas (solo título y artista). El plugin **valida** la respuesta: solo colecciones conocidas, textos cortos y limpios,
  años en un rango razonable. Si queda vacía o inválida, usa una búsqueda normal con el texto de la persona.
- La receta se convierte en una consulta de archive.org con la misma maquinaria de hoy (`within`, `searchDocs`). De los discos
  que devuelve se toman pistas sueltas, variando el disco y la página para que no suene siempre lo mismo.

### Reproducir y radio sin fin

- **Una canción**: `go.play` con la ref de la pista (`track:<id>/<archivo>`), `kind: "music"`.
  **Hay que comprobar con el kit** que Kino reproduce una pista suelta así. Si no lo hace, se usa
  `go.title` del disco.
- **Una mezcla o una radio**: `go.play` de la primera pista. Antes, el plugin guarda en `kino.storage` la **radio activa**: la
  receta y las pistas pendientes. Cuando la cola se acaba, Kino llama a `upNext`, que entrega las pendientes y, si no quedan,
  pide más a archive.org con la misma receta (≤50 por respuesta). **La IA no se llama en `upNext`.**
- **Historial**: `playerEvent` con `trackChanged`, que llega por tener `queue`, guarda las últimas 30 canciones (ref, título y
  artista) en `kino.storage`. De ahí salen «Tu radio» y «Canciones para ti». **Solo cuentan las pistas de música**
  (`netlabels`, `78rpm`, `etree`). Los capítulos de LibriVox y los episodios de radio antigua no entran (decisión mía, ver
  «Audiolibros y radio antigua»).

### Qué suena cuando se acaba (decidido por el usuario, 2026-12-17)

Kino llama a `upNext` al final de **cualquier** cola del plugin, no solo de la radio. La respuesta depende de qué la empezó:

| Qué estaba sonando | Qué hace `upNext` |
| --- | --- |
| Una canción tocada en una lista (búsqueda, «Canciones para ti», Mi música) | Primero entrega el resto de **esa** lista; cuando se acaba, sigue con **música parecida** |
| Un disco abierto desde la página de Kino (o desde cualquier lado sin lista del plugin) | Sigue con **música parecida** a ese disco: una receta **sin IA**, armada con la colección, los temas (`subject`) y la década del disco |
| La mezcla de ClaudIA con «Reproducir» | Toca la mezcla y **para** (responde vacío) |
| «Radio sin fin», «Tu radio» o una estación | **No para nunca**: pide más con la receta |

- Para saber qué la empezó, el plugin guarda una **sesión de reproducción** en `kino.storage` justo antes del `go.play`:
  `{ kind: "list"|"mix"|"radio", startRef, pendientes, receta? }`. `upNext` la usa **solo si la ref actual (`current.ref`) es
  una pista de esa sesión**, ya sea la primera o una que la sesión entregó. Si no lo es (un disco abierto desde Kino, otra cosa
  que la persona puso), es el caso «sin lista» y va a música parecida. Así la radio de ayer nunca vuelve sola.
- **Música parecida** nunca usa la IA y nunca repite las pistas de las últimas sesiones (comparando con el historial).
- **Interruptor** en Ajustes: «Al terminar, seguir con música parecida» (`autoplay`, `toggle`, prendido por defecto).
  Apagado, `upNext` solo entrega listas y radios que la persona pidió; lo demás para al terminar.
- A los audiolibros nunca se les agrega música parecida: un capítulo de LibriVox que termina responde vacío y Kino sigue con su
  propio orden de capítulos.

### Audiolibros y radio antigua (decisión mía)

- LibriVox **no** entra en el historial, en «Tu radio» ni en ninguna receta. La lista blanca de colecciones de la receta de
  la IA es `78rpm`, `netlabels`, `etree` y `oldtimeradio`. Así una radio nunca toca capítulos sueltos de una novela.
- La radio antigua sí puede tener **estaciones propias** («Misterio y ciencia ficción»), porque cada episodio se entiende
  solo. Sus episodios no entran al historial de música ni a «Canciones para ti».
- Los audiolibros se ven en la pestaña «Audiolibros», con las listas que ya existen.
- **Sin permiso de cola**: si la persona apaga «Dejar que continúe y edite mi cola», la radio suena una pista y para, igual que
  sin `queue`. No se muestra un error.

### Mi música

Canciones y discos guardados en `kino.storage`, en una clave propia y versionada (`fav1:`) aparte de la caché de álbumes.
Hay un tope de cantidad (por ejemplo 300 canciones), que el builder ajusta para no comerse los 256 KB. Se guarda desde el
menú ⋮ y se quita desde Mi música.

### ClaudIA: cuándo y qué pasa si falta

- Se usa **solo dentro de un toque**: el botón IA, renovar la radio o «Radio de esta canción» cuando hay ClaudIA. Nunca en
  `open`, ni en `upNext`, ni en un temporizador.
- `installed["xuper-plugin/kino-plugin-claudia"]` dice si está instalada. Si no lo está, el botón IA sigue visible y al
  tocarlo ofrece instalarla (`go.installPlugin`). El resto de la pantalla funciona igual.
- Errores (`provider_missing`, `timeout`, `rate_limited`, `provider_failed`): un toast corto y la búsqueda normal con el mismo
  texto. Nunca queda una pantalla vacía.

### TV

Mismo árbol, con valores por tamaño, como el plugin de video:

- la barra de abajo pasa a pestañas arriba;
- las filas se arman con nodos `titleCard` y llevan `focusData`;
- el campo de búsqueda sigue las reglas de texto en TV.

No hay diseño aparte.

### Carga, errores e idioma

- Esqueletos mientras carga.
- Un error amable con «Reintentar».
- Una fila que falla desaparece sin tumbar las demás.
- Todo texto en español e inglés (`text`/`textEn`) y en `TEXTS`.
- Las frases de error no nombran el dominio, como ya hace el plugin.

### Pruebas

- Las pruebas actuales siguen pasando.
- Pruebas nuevas, con el harness falso de archive.org y el `createKino(manifest).queue` del kit:
  - búsqueda de canciones (texto → pistas);
  - receta válida e inválida de la IA, con un ClaudIA falso;
  - `upNext` en cada caso de «Qué suena cuando se acaba» (lista, disco sin lista, mezcla que para, radio sin fin, interruptor
    apagado, capítulo de audiolibro, ref que no es de la sesión);
  - `playerEvent` guarda el historial;
  - Mi música;
  - la pantalla sin ClaudIA.
- `node sdk/validate.mjs .`, más `node sdk/run.mjs . screen` en celular, celular inmersivo y TV.

## Decisiones mías (no del usuario), para revisar

- La pantalla es para el celular; el TV se adapta con valores por tamaño, sin un diseño aparte.
- ClaudIA va en `recommends`, no en `bundles`. El botón IA se ve siempre y, sin ClaudIA, ofrece instalarla.
- La IA solo se llama dentro de un toque; nunca en `upNext` ni al abrir.
- «Tu radio» se renueva solo cuando la persona la toca y la receta tiene más de un día.
- LibriVox queda fuera del historial y de las recetas; la radio antigua tiene estaciones, pero no cuenta como historial.
- apiVersion 35 y versión 2.0.0. La `section` se mantiene como respaldo.
- Fuera de esta versión: el botón en el reproductor de música, el widget y el panel con la cola.

## Lo que queda al builder

- El texto exacto de los prompts y del `schema` para ClaudIA.
- Las recetas de las estaciones fijas y sus colores, partiendo de los del mockup.
- Cómo partir `plugin.js`: un solo archivo como hoy, o un paquete con módulos si crece mucho (la guía tiene «Structure a bigger
  plugin»).
- Los topes exactos de historial, favoritos y pistas pendientes dentro de los 256 KB.
- Qué icono de la tabla de Kino usar en el menú.
- Actualizar el README y las capturas al final.
