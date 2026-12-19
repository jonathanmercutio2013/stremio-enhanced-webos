# Stremio Enhanced TV (no oficial)

**[Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) llevado a los televisores LG con webOS.** Tiene los mismos plugins, temas y ajustes, más navegación con el control del TV, y usa el reproductor propio del televisor (decodificación por hardware, HDR).

> **Crédito:** todo esto está construido sobre **[Stremio Enhanced](https://github.com/REVENGE977/stremio-enhanced) de [REVENGE977](https://github.com/REVENGE977)** (MIT). Este port para TV se publica con su visto bueno. Dale una estrella y apoya el proyecto original.
>
> Es un proyecto de la comunidad. **NO** está afiliado, respaldado ni soportado por Stremio / Smart Code, ni por el autor de Stremio Enhanced. No les reportes a ellos fallas de este port; abre un issue aquí.

**Estado: beta (1.3.31-beta.35).** Funciona bien en un TV con webOS 6: reprodujo sin problemas un remux 4K HDR de 44 GB, con el HDR activo. Mira los [problemas conocidos](#problemas-conocidos).

> **beta.35 (la saga, y más como esta):**
> - **"La saga" / "Más como esta" en la página de cada película y serie.** Un botón debajo de "Ver más" abre una página con la saga en orden de estreno (precuelas y secuelas, marcando la que estás viendo) y títulos parecidos. Elige un póster para abrirlo. Las sagas salen de Wikidata ("parte de la serie") y los parecidos del catálogo de Stremio con los mismos géneros; solo se envía el id de IMDb del título.
> - **Servidor propio (opcional).** Un servidor pequeño tuyo en el plan gratis de Cloudflare ([docs/CLOUD.md](docs/CLOUD.md)) mejora las sagas y las recomendaciones (colecciones y recomendaciones de TMDB) y guarda las traducciones de subtítulos con IA para todos tus TVs. Apagado hasta que pongas su dirección y clave en Ajustes, Enhanced, Player.
> - **Películas dobladas:** si el audio deja de estar en español después de que la app puso los forzados, cambia a los subtítulos completos en español.
>
> **beta.34 (más opciones de subtítulos):**
> - **Sin anotaciones para sordos.** Quita de los subtítulos externos las descripciones de sonidos como [puerta cruje] o (SUSPIRA) y los nombres de quien habla. Se puede apagar en Ajustes, Enhanced, Player.
> - **Películas dobladas.** Si el audio está en español, la app pone los subtítulos forzados (solo las partes habladas en otro idioma) cuando el archivo o un addon los trae. Si elegiste un subtítulo a mano, se respeta.
> - **"No sincronizado" en el menú** al lado de un subtítulo en español que no coincide con la versión que estás viendo.
> - **Traducción con IA (opcional, con tu propia clave gratis).** Si un título no tiene subtítulos en español, o el español que hay no se pudo verificar ni sincronizar con tu versión, traduce el inglés con Google Gemini, lo ajusta a tu versión y lo agrega al menú como "Español (IA)". Pones tu propia clave de la API de Gemini en Ajustes, Enhanced, Player; se queda en el TV y solo se envía a Google. Con la clave gratis una película tarda unos 4 minutos; guarda en el TV las últimas 10 traducciones, así al volver a entrar no espera ni gasta cuota.
>
> **beta.33 (subtítulos sincronizados):**
> - **Español sincronizado solo.** Si los subtítulos en español se hicieron para otra versión de la película (otro corte de Amazon, iTunes 4K a 24 cuadros, etc.), la app los re-ajusta a la versión que estás viendo y los pone primero en el menú, marcados "Sincronizado". Compara los tiempos de cada línea con un subtítulo hecho para esa misma versión; calcula el retraso y la diferencia de velocidad. Todo ocurre en el TV: no escucha el audio ni usa servidores, y no es la sincronización de pago de Stremio. Si elegiste un subtítulo a mano, se respeta.
> - **Los subtítulos que trae el propio archivo ya aparecen en el menú** (por ejemplo, un MKV con español latino incluido). Antes no salían en el TV. Si el archivo trae español, te avisa.
> - **Si no hay un subtítulo hecho para tu versión,** usa como reloj los tiempos de los subtítulos del propio archivo, que siempre están sincronizados.
> - **Versiones con escenas distintas** (una escena extra, otra intro): se ajusta por tramos.
> - **Si no se pudo sincronizar, te avisa** (solo si usas subtítulos en español), para que pruebes otra fuente.
>
> **beta.32 (TV LG más nuevos):**
> - **Probado en los motores web de webOS 25 y webOS 26,** y en uno cercano al de webOS 23, en un PC: funcionan el arranque, el reproductor, moverse en el tiempo, los subtítulos, Reanudar, los perfiles y los plugins. En un TV de verdad solo se ha usado con webOS 6. Si tienes un LG más nuevo, abre un issue y cuéntanos cómo te va.
> - **El control ya no pierde su lugar** cuando se cierra uno de los avisos de temporada de Stremio.
>
> **beta.31 (moverse en el tiempo):**
> - **Izquierda y derecha mueven el tiempo de una vez,** con los controles ocultos o después de pulsar arriba o abajo. Antes, arriba y abajo llevaban a reproducir/pausar, donde izquierda y derecha solo cambiaban de botón.
> - **Cada toque suma un paso** (10 segundos de fábrica, se cambia en Ajustes → Reproductor) y el video salta una sola vez, cuando dejas de pulsar. Si mantienes la tecla va cada vez más rápido: unos 10 minutos en 6 segundos en una película.
> - **Un cartel grande sobre la barra** muestra a qué minuto vas y cuánto te mueves, por ejemplo "00:33:07 −1:00". OK salta de inmediato y Atrás cancela y te deja donde estabas.
> - **Botones nuevos de retroceder y adelantar** al lado de reproducir, para el control y el puntero.
> - **El puntero cae donde haces clic en la barra.** Con la escala de interfaz del TV, un clic en la mitad de la barra iba al 70 %. La barra también es más gruesa y fácil de acertar.
>
> **beta.30 (Reanudar recuerda los subtítulos):**
> - **"Reanudar" vuelve a poner el subtítulo que usaste,** o ninguno si los tenías apagados, junto con su retraso y la pista de audio. Stremio guarda eso por enlace de video, y los addons de debrid dan un enlace nuevo cada vez, así que se perdía. Ahora se guarda por título y solo en este TV. El siguiente episodio de una serie conserva el idioma.
> - **El español latino es un idioma aparte,** "Español (Latino)", sin importar cómo lo marque el addon. Antes Stremio no reconocía nombres como "Spanish (LA)".
> - **Opción nueva para ver solo subtítulos en español e inglés:** Ajustes → Enhanced → Player → Subtitle languages. Pone primero el latino, luego el castellano y luego el inglés. Viene apagada: se ven todos los idiomas.
> - **El menú de subtítulos abre antes** cuando un addon manda muchos: aparece con los primeros y agrega el resto enseguida.
>
> **beta.29 (Reanudar con fuentes torrent):**
> - **"Reanudar" ya no falla con "el servidor de transmisión no está disponible".** El TV no tiene servidor de streaming, así que las fuentes torrent (las que los addons P2P marcan como torrent) no pueden reproducirse en él. Cuando la última fuente usada fue un torrent, "Reanudar" ahora reproduce la mejor fuente directa o de debrid, desde donde quedaste. La etiqueta de "último usado" se queda en el torrent, porque esa fue la fuente que usaste.
> - **"Recomendado TV" solo muestra lo que el TV puede reproducir:** mientras no haya servidor de streaming deja fuera las fuentes torrent y los enlaces que necesitan que el servidor les agregue cabeceras. Los enlaces marcados como "no listos para web" se quedan, porque el reproductor propio del TV sí los reproduce.
> - **Un mensaje claro en una fuente torrent:** dice que la fuente necesita un servidor de streaming y qué hacer: elegir una fuente directa o de debrid, o poner en Ajustes → Streaming la dirección de un servidor de Stremio de tu red. Con ese servidor puesto, los torrents se reproducen y nada de lo anterior cambia.
>
> **beta.28 (botones de la ficha):**
> - **El nombre de cada botón sale justo encima de él.** Con la escala de interfaz del TV, el nombre de "Añadir a la biblioteca", "Visto", "Me gusta" y los demás botones redondos salía muy arriba, en medio de la descripción. El mismo arreglo pone en su sitio otros menús emergentes.
> - **Botones más grandes, como en las principales apps de streaming en un TV:** una sola fila, todos de la misma altura, con íconos y texto más grandes, y más espacio después de "Reanudar" para que su halo no se monte sobre "Añadir a la biblioteca".
> - **"Reanudar" ya no se pone verde con el Magic Remote:** cuando el puntero sale de él, vuelve al borde dorado.
>
> **beta.27 (foco en Reanudar):**
> - **La ficha abre con el foco en "Reanudar"** cuando el título tiene progreso guardado, como Netflix, Prime Video y Disney+ en un TV: presionas OK y sigue donde quedaste. Al volver del reproductor también queda ahí. Nunca mueve el foco si ya presionaste una tecla, usas el puntero o abriste un menú.
> - **Relleno dorado ahora siempre significa "estás aquí".** "Reanudar" se ve con borde dorado mientras el foco está en otro lado; con el foco se rellena de dorado con un halo.
>
> **beta.26 (botón Reanudar):**
> - **"Reanudar" sale siempre que un título tenga progreso guardado.** Antes salía solo a veces, por dos razones:
>   - Stremio 6.1.3 lo muestra en una película solo si el addon de metadatos la lista como video, y la mayoría no lo hace.
>   - Los addons de debrid dan un enlace nuevo cada vez, así que la última fuente usada ya no coincidía con la lista de hoy.
> - **Cómo encuentra la fuente ahora:** busca la misma (mismo archivo del torrent, mismo nombre de archivo, o mismo nombre en el mismo addon), y con ella vuelve la etiqueta de "última usada".
> - **Si no está:** reanuda con el enlace que Stremio guardó. Si en este TV no hay nada guardado (se vio en otro dispositivo), usa la primera fuente de "Recomendado TV".
> - **En todos los casos** la reproducción empieza en el minuto guardado.
>
> **beta.25 (rendimiento):**
> - **Arranca más rápido y usa menos memoria:** la app ya no lleva una segunda copia del núcleo de 4.6 MB dentro de su script principal (6.4 MB de texto que se leían en cada arranque). Medido en un TV webOS 6: la interfaz está lista en 7.8 s en vez de 9.5 s y la pantalla de perfiles aparece en 19.6 s en vez de 21.2 s. En el Inicio la app usa 162 MB en vez de 226 MB (LG recomienda menos de 250 MB), así el TV la cierra menos y volver a ella sigue tardando unos 2 s. Una copia aparte del núcleo (`core-wasm.js`) solo se carga si algún TV no deja leer el archivo del núcleo, para que ningún TV se quede sin arrancar.
> - **Las fichas abren antes:** la lista de fuentes dibuja las primeras 20 al instante y el resto justo después; con 240 fuentes, los botones de la ficha aparecen en unos 2.3 s en vez de 3.7-4.3 s.
> - **Fondos más livianos:** webOS dibuja las apps a 1920x1080 como máximo, así que las imágenes de TMDB en tamaño original (hasta 3840x2160) se piden a 1280 px de ancho, cerca de una décima parte de la memoria. Si la pequeña falla, carga la original.
> - Los tráileres siguen abriéndose con código QR (se probó reproducirlos dentro de la app y se descartó: YouTube muestra anuncios y su reproductor insertado fallaba a mitad del tráiler en el TV).

> **beta.24:**
> - **El foco vuelve donde estabas:** al abrir una película o serie desde Inicio, Búsqueda, Descubrir o Biblioteca y pulsar Atrás, el foco regresa al mismo póster en la misma fila, en vez de saltar al ícono de Inicio del menú. Funciona con el botón Atrás del control y con el botón "<" de la pantalla, y el menú ya no parpadea en dorado al volver. No mueve el foco si ya empezaste a moverte con el control.
> - **"Panel" ahora se llama "Inicio"** (el botón de la casa del menú).
> - **Ícono nuevo:** una "E" original de tres barras inclinadas (dorado, ámbar, coral) sobre un cuadro de vidrio grafito. La pantalla de carga usa ahora el ícono grande, así se ve nítido.

> **beta.23:**
> - **Aviso de actualización más claro:** el aviso de una versión nueva de Stremio Enhanced ahora dice que es la versión para PC (sus instaladores no sirven en el TV), que lo que aplique al TV llega en una versión de esta app por Homebrew Channel, y trae "No mostrar para esta versión". Sigue el idioma de la app.
> - **Revisado Stremio Enhanced 1.3.1:** sus cambios son de la app de escritorio (Discord, reproductores externos, bandeja, mpv, ventanas, Flatpak). Su arreglo de seguridad (una lista cerrada de órdenes del reproductor para los plugins) ya era como funciona la app de TV.

> **beta.22:**
> - **"Recomendado TV" en el selector de fuentes:** una opción nueva junto a "Todo" que muestra solo las fuentes que tu TV puede reproducir, según lo que el propio TV reporta que decodifica (video: HEVC, AV1, VP9, Dolby Vision; audio: DD+, AC-3, TrueHD, DTS). Pone primero Dolby Atmos en DD+ (el Atmos que el TV pasa a una barra de sonido por HDMI ARC/eARC), luego DD+ 7.1/5.1, DD 5.1 y otros envolventes, y al final estéreo; dentro de cada nivel, primero 4K y HDR. Los formatos que el TV no decodifica (por ejemplo TrueHD o DTS en muchos LG) quedan fuera, y una nota arriba dice qué reportó el TV. La elección se recuerda.

> **beta.21:**
> - **Sin líneas doradas:** lo que está seleccionado ahora se rellena en dorado sólido con texto oscuro, como Ver más y el menú lateral, en todas partes (botones, lista de fuentes, barra de búsqueda, reproductor y su aviso "A continuación"). Los pósters se iluminan con un brillo dorado y los perfiles con un disco dorado detrás del avatar.
> - **Sin barra de scroll en la página de un episodio:** con la imagen del episodio, la descripción empujaba los botones fuera de la pantalla y aparecía una barra. Ahora la descripción tiene máximo 6 renglones y baja hasta 3 si hace falta para que todo quepa; Ver más sigue mostrando el texto completo.

> **beta.20:**
> - **El mismo dorado intenso en todo:** el botón de atrás < y el menú lateral de Configuración se iluminaban opacos, porque Stremio los dibuja al 60 % y al 40 %. Ahora, al seleccionarlos, quedan al 100 %, igual de intensos que Ver más.
> - Una prueba automática nueva selecciona cada elemento de cada pantalla y confirma que se ilumina en dorado sólido.

> **beta.19:**
> - **Página de la película:** la descripción ahora llega hasta 6 renglones, con Ver más debajo, y con letra más grande.
> - **Ficha más compacta:** el año, la duración, la clasificación, el puntaje de IMDb y los géneros van al lado del título. La sinopsis empieza más arriba, usa todo el alto libre y tiene letra más grande.

> **beta.18:**
> - **Ver más** ahora está en todas las páginas de películas y series, aunque la descripción sea corta, así la ficha con reparto y créditos siempre está a un clic.
> - **Clasificación por edad:** algunos addons mandan la clasificación (PG-13, TV-MA, 16+) mezclada con los géneros. Ahora sale de los géneros y se muestra como etiqueta propia junto al año, la duración y el puntaje de IMDb, en la página de la película, en la ficha lateral y en la ficha.

> **beta.17:**
> - **Página de la película:** la descripción se corta en 8 renglones. Si no cabe, el botón **Ver más**, o un clic en el texto, abre la nueva **ficha**. Muestra el póster, el logo, el año, la duración, el puntaje de IMDb, los géneros, la sinopsis completa en un recuadro que se recorre con las flechas, el reparto, la dirección y el guion. En títulos de IMDb también muestra el país y los premios, que vienen de Cinemeta, el servicio público de Stremio, que solo recibe el id de IMDb. La ficha usa el mismo estilo dorado, y Atrás la cierra.
> - La ficha lateral sigue mostrando la descripción completa con su barra de scroll.

> **beta.16:**
> - **Sin la sección de Addons en el TV.** Los addons se instalan y se administran desde Stremio en la web o en el escritorio con la misma cuenta, y el TV los toma. Se ocultan la entrada del menú lateral y el botón "Instalar addons".
> - **Orden por compatibilidad:** dentro de cada proveedor, las fuentes que el TV maneja peor quedan al final, y el resto respeta el orden del addon. Eso incluye las fuentes 4K en un TV Full HD (la app lo lee del TV), AV1 en TV anteriores a 2020 y las fuentes solo DTS cuando las muestras. Una nota lo indica.

> **beta.15:**
> - **Filtro de fuentes según el modelo del TV:** los TV LG de 2020, 2021, 2022 y 2025 no decodifican audio DTS. En esos TV se ocultan las fuentes que solo traen audio DTS, y una nota con el botón **Mostrar** permite verlas igual. Las fuentes con DTS y otra pista de audio se quedan. Si todas son DTS, no se oculta nada y sale un aviso. En los TV de 2023, 2024 y anteriores se ve todo.
> - **Barras de scroll:** las listas verticales (fuentes, ficha lateral, páginas) siempre muestran su barra, en morado.

> **beta.14:** la ficha lateral (Descubrir, Biblioteca) mantiene el ancho, pero la letra es más grande y la descripción se ve completa hacia abajo. El puntaje de IMDb y los géneros ahí son solo información.

> **beta.13:**
> - **Atrás en la página de una película:** desde la lista de fuentes (con su tarjeta de información abierta), Atrás te lleva a los botones de la película y ya no al Inicio. Un segundo Atrás sale de la página.
> - **Tráiler:** muestra un código QR para verlo en el celular. En la beta.12, Atrás en la app de YouTube llevaba al inicio de YouTube, y YouTube no se reproduce dentro de una app instalada en el TV.
> - **Volvieron Me gusta y Me encanta.** Son las calificaciones de tu cuenta de Stremio y funcionan como en el escritorio. Compartir sigue oculto.

> **beta.12:**
> - **Página de detalle:** la descripción se ve completa (hasta 9 líneas) con letra más grande. El año, la duración, el puntaje de IMDb y los géneros también son más grandes. El puntaje de IMDb y los géneros son solo información, así que el control ya no se detiene en ellos.
> - **Botones:** en el TV ya no están Me gusta, Me encanta ni Compartir. Se quedan Tráiler, Añadir a la biblioteca y Marcar como visto.
> - **Tráiler:** abre el tráiler en la app de YouTube del TV, y con Atrás vuelves aquí. El reproductor de tráileres de Stremio necesita un script de YouTube que esta app bloquea por seguridad, por eso mostraba un error.

> **beta.11:**
> - **Carátulas:** funcionan como en Stremio Enhanced. OK abre el título, y el menú ⋮ es para el Magic Remote. El menú de mantener OK de las beta.9/beta.10 ya no existe.
> - **Reproductor:** el botón "más" (copiar enlace, descargar, VLC) está oculto. La barra de tiempo muestra un aro dorado en el círculo del tiempo actual en vez de un recuadro, y los botones del reproductor son círculos dorados.
> - **Pantalla completa:** ya no hay botón de pantalla completa en el TV.
> - **Lista de fuentes:** letra más grande en un panel más ancho. La fuente seleccionada muestra una tarjeta que explica sus datos: calidad, formatos de video y audio, tamaño, tasa de bits, antigüedad, caché y biblioteca, puntuación e idiomas.

> **beta.10:** el menú de las carátulas, corregido. Se abre al mantener OK 1.5 s. Solo se abre uno a la vez, con todas las opciones y el foco dorado en **Reproducir**. Arriba y abajo te mueves por él, y Atrás lo cierra. Cuando Stremio no tiene una fuente guardada, Reproducir abre el título en el episodio donde ibas, para elegir la fuente.

> **beta.9:** carátulas: OK corto abre el título y **mantener OK** abre su menú (Reproducir, Detalle, Quitar de Seguir viendo...), que antes solo se alcanzaba con el puntero. La carátula seleccionada lo indica ("Mantén OK: más opciones"), y la X y el botón del menú son más grandes. Lo último que quedaba en verde (círculos de reproducir, botones, barras de progreso, el cursor de texto) ahora es dorado. La pantalla de perfiles ya no muestra la barra superior, y una carátula ya no queda con el aro cuando te mueves a otra.

> **beta.8:** un solo color de selección en toda la app: todo lo que se resalta (menús, carátulas, botones, Settings, detalle de los títulos, diálogos, teclado del PIN, barra de búsqueda) usa el dorado del anillo de los perfiles; el contorno verde ya no existe, y el ícono de la app también cambió. Instálala encima de tu versión actual: tu sesión y tus ajustes se conservan. Homebrew Channel la ofrece como actualización.
>
> **beta.7:** un estilo más limpio. La pantalla de perfiles muestra solo "¿Quién está viendo?", los perfiles y la ayuda del control (Cerrar sesión sigue en Settings). La pantalla del PIN es una tarjeta con el nombre del perfil, cuatro puntos y un teclado de botones redondos. El menú lateral, las carátulas y la barra de búsqueda tienen su propio estilo de selección.
>
> **beta.6:** pantalla de perfiles al estilo TV: avatares grandes y redondos, un anillo dorado alrededor del perfil en el que estás y, abajo, una ayuda para el control y el Magic Remote. Instálala encima de tu versión actual: tu sesión y tus ajustes se conservan. Homebrew Channel la ofrece como actualización.
>
> **beta.5:** las pantallas del PIN muestran un teclado numérico en pantalla (0-9, borrar, limpiar) en vez del teclado completo del TV; los botones numéricos del control también sirven. Instálala encima de tu versión actual: tu sesión y tus ajustes se conservan.
>
> **¿Instalaste la beta.4?** La beta.4 (estuvo publicada unas horas) usaba otro identificador, así que quedó instalada como una segunda app al lado de la original. La beta.5 vuelve al identificador original: desinstala la app de la beta.4 e instala la beta.5, que actualiza tu app de siempre.

> **Cada quien pone lo suyo.** Esta app **no trae addons, ni fuentes, ni contenido, ni cuentas, ni claves de API**. Inicias sesión con tu propia cuenta de Stremio y usas tus propios addons y servicios. Lo que veas, y si es legal donde vives, es tu responsabilidad.

[Read in English](README.md)

---

## Capturas

Tomadas de la propia app (modo invitado con el catálogo público; los nombres de perfil son de ejemplo).

| Perfiles | PIN |
|---|---|
| ![¿Quién está viendo?](docs/screenshots/01-profiles.jpg) | ![Pantalla del PIN](docs/screenshots/02-pin.jpg) |
| **Inicio: menú lateral seleccionado** | **Inicio: carátula seleccionada** |
| ![Menú lateral](docs/screenshots/03-home-menu.jpg) | ![Carátula](docs/screenshots/04-home-poster.jpg) |
| **Barra de búsqueda seleccionada** | **Detalle de un título** |
| ![Barra de búsqueda](docs/screenshots/05-search.jpg) | ![Detalle](docs/screenshots/06-details.jpg) |
| **Settings** | |
| ![Settings](docs/screenshots/07-settings.jpg) | |

Las carátulas e imágenes vienen del catálogo público y son de sus dueños.

## Qué trae

- **Stremio Web 6.1.3** (la misma versión de web.stremio.com), compilado localmente y empaquetado dentro de la app. Así siguen funcionando los plugins y temas de la comunidad que dependen de sus nombres de clase.
- **Todo lo de Enhanced 1.3.0 que puede existir en un TV:**
  - el sistema de plugins y temas, con el registro de la comunidad y los ajustes de cada plugin;
  - las páginas de ajustes de Enhanced;
  - la API `StremioEnhancedAPI` para plugins;
  - la persistencia del volumen, el aviso de actualizaciones y más.
- **Lo propio del TV:**
  - navegación espacial con las flechas y con el Magic Remote;
  - manejo de la tecla Atrás;
  - interfaz al 125%, pensada para TV (se puede ajustar en cada equipo);
  - reproducción con el reproductor nativo de webOS (WebOsVideo), con cambio de pista de audio y de subtítulos;
  - la barra y los menús del reproductor (audio, subtítulos, velocidad, opciones, episodios) funcionan con flechas, OK y Atrás.
- **Arranque más rápido y regreso instantáneo:**
  - el motor de Stremio se empieza a preparar desde el primer momento, en paralelo con el resto de la app: unos 4 s menos en un arranque en frío en webOS 6 (pantalla de perfiles a los ~21 s en vez de ~25 s, medido en un LG NANO85 de 2021);
  - **"Leave" deja la app lista.** Atrás en la pantalla de inicio → *Leave* manda la app a segundo plano en vez de cerrarla. Al volver a abrirla aparece al instante, justo donde estabas. Lo que cambies en la web (addons, biblioteca) aparece al volver. *Settings → TV → Close app completely* sigue cerrándola del todo;
  - la pantalla de perfiles y la del PIN quedan listas para el control de una vez;
  - **pantalla de perfiles al estilo TV:** avatares grandes y redondos; el perfil en el que estás lleva un anillo dorado (las flechas lo mueven y con el Magic Remote aparece en el perfil que señalas), y una línea abajo explica las flechas, OK y el Magic Remote, en español o inglés según el idioma de Stremio;
  - **teclado numérico para el PIN:** los PIN de perfil (la pantalla del PIN y Settings → seguridad del perfil) se escriben con un teclado 0-9 en pantalla, nunca con el teclado completo. Los números y el botón de borrar del control también funcionan.
- **La app nunca se sale.** Ningún enlace, botón ni fuente abre el navegador del TV, otra app o una página web. Una fuente que solo es una página web muestra "This source opens a web page and can't play in the app"; los demás enlaces muestran su dirección y un código QR para abrirlos en el teléfono.
- **Un solo IPK para webOS 6 en adelante** (webOS 6, 22, 23, 24, 25, 26). El núcleo de Stremio (Rust → WASM) se recompila desde el código fuente sin `externref`, para que funcione en el Chromium 79 de webOS 6. En esos televisores los plugins se transpilan al cargarlos.

### Lo que no puede existir en un TV

Son partes de Enhanced que solo existen en escritorio: libmpv, reproductores externos, Discord Rich Presence y el ícono de la bandeja.

**No hay servidor de streaming integrado.** Los enlaces de debrid y HTTP se reproducen directo. Para torrents, corre Stremio Service en un PC o NAS de tu red y pon su URL en los ajustes del servidor de streaming de Stremio.

---

## Instalación

Necesitas un **TV LG con webOS 6.0 o superior** (modelos de 2021 en adelante) y una cuenta de desarrollador de LG (gratis). En televisores más viejos la app muestra "Requires webOS TV 6+".

1. **Activa el Modo Desarrollador en el TV.**
   1. Crea una cuenta gratis en [webostv.developer.lge.com](https://webostv.developer.lge.com/).
   2. Instala la app **Developer Mode** desde la LG Content Store e inicia sesión.
   3. Activa **Dev Mode Status** (el TV se reinicia).
   4. Activa **Key Server**.
   5. Anota la **IP** del TV y la **passphrase** que muestra la app.
2. **Descarga el IPK** desde [Releases](../../releases/latest).
3. **Instálalo** con una de estas opciones:
   - **[webOS Dev Manager](https://github.com/webosbrew/dev-manager-desktop)** (lo más fácil: una app gráfica para Windows, macOS y Linux). Agrega el TV con su IP y su passphrase, y arrastra el IPK.
   - **ares CLI** (del [webOS TV CLI](https://webostv.developer.lge.com/develop/tools/cli-installation)):
     ```sh
     ares-setup-device -a lgtv -i "username=prisoner" -i "host=IP_DEL_TV" -i "port=9922"
     ares-novacom --device lgtv --getkey          # pide la passphrase
     ares-install --device lgtv io.unofficial.stremioenhancedtv_1.3.20_all.ipk
     ```
   - **Windows, desde un clon de este repo:** después de `npm install`, ejecuta `instalar-en-tv.cmd`. Pide la IP y la passphrase, instala la app y la abre.
   - **[Homebrew Channel](https://github.com/webosbrew/webos-homebrew-channel)** (después de configurarlo no necesitas el PC, e instala las actualizaciones): en Homebrew Channel abre **Settings**, en *Repositories* elige **Add repository** y escribe
     `https://raw.githubusercontent.com/jonathanmercutio2013/stremio-enhanced-webos/main/homebrew/apps.json`
     y luego busca *Stremio Enhanced TV* en la lista de apps e instálala. Este es el repositorio propio de la app; no está en el repositorio oficial de webOS Homebrew.

> **El Modo Desarrollador vence.** La app Developer Mode muestra el tiempo que le queda a la sesión. Extiéndelo desde esa app antes de que se acabe; si no, el TV borra las apps instaladas así. El webOS Dev Manager también puede extenderlo.

### Primer uso

Inicia sesión con tu cuenta de Stremio (o úsala sin cuenta). Tus addons, tu biblioteca y "Continuar viendo" se sincronizan como siempre. Los ajustes de Enhanced están en **Settings**, en sus propias secciones.

Para salir, presiona Atrás en la pantalla de inicio y elige **Leave**, o usa el botón Home del control: la app espera en segundo plano y vuelve al instante. El TV igual puede cerrarla si necesita memoria o tras apagarse del todo; en ese caso el siguiente arranque es en frío.

---

## Problemas conocidos

- En la lista de apps del TV la versión aparece como `1.3.20` (webOS exige una versión numérica). Settings → Enhanced → TV → Diagnostics muestra la versión exacta, `1.3.3-beta.7`, y una línea *Startup* con los tiempos de arranque.
- Un arranque en frío en webOS 6 sigue tardando unos 20 segundos. La mayor parte (~14,5 s) es el TV preparando el motor de Stremio, cosa que hace en cada arranque en frío: webOS 6 no guarda WebAssembly ya compilado. Salir con *Leave* o Home lo evita en la siguiente apertura.
- Algunas pantallas necesitan un servidor de streaming o un mensaje especial del servidor (enlaces de descarga, algunos avisos) y no se pudieron probar de punta a punta.
- El aviso de actualizaciones solo avisa que salió una versión nueva de Enhanced. La app no se actualiza sola: instala el nuevo IPK de este repo.

¿Encontraste otra cosa? [Abre un issue](../../issues) con el modelo del TV, la versión de webOS y los pasos para reproducirlo.

---

## Seguridad

- **Los plugins son código.** Instalar uno ejecuta su JavaScript dentro de la app, igual que en Enhanced de escritorio. Antes de que corra algo nuevo, el port pide tu consentimiento y muestra el hash del archivo; un plugin actualizado vuelve a pedirlo. Instala solo plugins en los que confíes.
- **Navegación aislada:** se interceptan `window.open`, los clics en enlaces, los formularios y las descargas, así que nada puede llevar la app a una página web ni abrir el navegador. Un plugin que instales es código de confianza y aun así podría navegar por su cuenta; está documentado como riesgo residual aceptado.
- Los temas se limpian: se neutralizan los `@import` y `url()` remotos, y solo se permiten fuentes de Google Fonts y jsDelivr.
- Un servicio mínimo dentro del TV descarga archivos de plugins y temas solo cuando CORS bloquea la descarga directa (archivos de releases de GitHub). Solo usa HTTPS, bloquea direcciones privadas, de loopback y link-local, y limita el tamaño y el tiempo.
- La revisión completa está en [SECURITY_REVIEW.md](SECURITY_REVIEW.md) (en inglés). No quedó ningún hallazgo alto ni medio abierto. Hay tres residuales bajos, aceptados y documentados.

---

## Compilar desde el código

Requisitos:
- Node.js 20+;
- Docker, solo la primera vez, para recompilar el WASM del núcleo de Stremio (queda en caché, y su sha256 está fijado en `tools/core/expected-wasm.sha256`);
- Python 3, solo para `npm run icons`.

```sh
npm ci
npm run build      # stremio-web + capa enhanced-tv, ensamblado, verificaciones, y dist/ipk/*.ipk
cd tests && npm ci && node run-all.mjs    # pruebas unitarias, estáticas y e2e en Chromium 108 (ENGINE=79 para Chromium 79)
```

La estructura del repo y los documentos de diseño están en el [README en inglés](README.md#build-from-source).

---

## Licencia

- **El paquete de la app (IPK) es GPL-2.0.** Incluye una compilación de [Stremio Web](https://github.com/Stremio/stremio-web), que es GPL-2.0 (© Smart Code OOD). El código fuente correspondiente completo es este repositorio: `upstream/`, `patches/` y las herramientas de compilación. `THIRD_PARTY_NOTICES.txt`, dentro del IPK, lista cada paquete incluido con su licencia.
- **El código propio de este port** (`src/`, `tools/`, `webos/`, `tests/`) también se publica bajo GPL-2.0. Ver [LICENSE](LICENSE).
- **Stremio Enhanced** es MIT © REVENGE977. Su licencia está en `upstream/stremio-enhanced/LICENSE.md`.
- **Stremio Core** (`stremio-core-web`) y **Stremio Video** son MIT © Smart Code OOD.
- **QR Code generator** de Project Nayuki es MIT (incluido en `src/ui/vendor/qrcodegen.ts`).
- **Fuentes** que trae Stremio Web: Plus Jakarta Sans (SIL OFL 1.1, texto en `tools/licenses/`) y las banderas de Twemoji (CC-BY 4.0, © Twitter, Inc. y colaboradores).
- **Servicios en línea que consulta la app (no incluye nada de ellos):** Cinemeta y las imágenes de metahub de Stremio (ficha, "más como esta", pósters), Wikidata (sagas; sus datos son CC0) y, solo con tu propia clave o servidor, Google Gemini (traducción de subtítulos) y TMDB a través de tu servidor. Los términos de cada uno aplican a lo que le pides; aviso de TMDB: "This product uses the TMDB API but is not endorsed or certified by TMDB" (ver [docs/CLOUD.md](docs/CLOUD.md)).
- **Punto abierto:** Stremio Web depende de `@stremio/themes`, que se publica como GPL-3.0-only, mientras que Stremio Web es GPL-2.0. Este port hereda esa situación de upstream sin cambios, y no la resuelve.

"Stremio" es una marca de Smart Code OOD. Este proyecto usa el nombre solo para describir con qué funciona la app. LG y webOS son marcas de LG Electronics.

**Sin garantía.** Este software se entrega "tal cual", sin garantía de ningún tipo (ver las secciones 11 y 12 de la GPL-2.0). No incluye, aloja ni enlaza ningún contenido.
