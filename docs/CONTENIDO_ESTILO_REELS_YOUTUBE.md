# Análisis de estilo de reels y packaging de YouTube (nov 2026)

Fuente de verdad de este módulo: qué hace, de dónde sale cada regla, qué está verificado y **qué falta
por comprobar**. Si tocas `lib/social/reel-style.ts`, `lib/content/hookscore.ts`, `lib/youtube/packaging.ts`
o el radar, actualiza este documento en el mismo PR.

## 1. Qué hace, en una frase por pantalla

| Pantalla                                               | Qué ve el usuario                                                                                                                                                                      |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Instagram › Reels propios › «Análisis»                 | El reel dividido en **piezas de estilo** (hook, ritmo de habla, estructura, montaje, transiciones, color), con línea temporal de beats y cortes, y botones para medir audio y píxeles. |
| Instagram › Competencia › «Estilo» / «Analizar estilo» | Lo mismo para reels de la competencia (antes el análisis no se mostraba en ningún sitio).                                                                                              |
| Instagram › Investigación                              | Las piezas de la IA (estructura, ángulo, conciencia, LF8) bajo el análisis existente.                                                                                                  |
| Cualquier análisis › «Mi estilo»                       | Guarda la mejor pieza de cada reel, las combina en una guía, la exporta (Markdown/JSON) y envía las reglas de guion al estilo del generador.                                           |
| Instagram › filtro YouTube                             | «Así saldrán los próximos Shorts»: título y descripción que el espejo automático va a usar, con la nota del linter y por qué ganó ese título.                                          |
| Instagram › Radar                                      | Outlier solo con ≥4 posts del creador; badge «sin base (N posts)» y la **fórmula de hook** del caption.                                                                                |
| **Vídeos cortos** (menú propio)                        | Reels + Shorts en una cuadrícula con nota de hook y ritmo de montaje; Mi estilo a página completa; Shorts en YouTube; Probar hooks. Ver §7.                                            |
| **Long form** (menú propio)                            | Vídeos largos del canal con múltiplo sobre tu mediana, revisión de título/descripción/capítulos y «Arregla esto primero»; Título y miniatura; Probar hooks. Ver §7.                    |

## 2. De dónde sale cada regla

Dos repos MIT de terceros. Se portó la **lógica**, no se copió la app.

### Visual Style Builder — `KallawayContent/visual-style-builder`

App local (OpenCV, Apple Vision, PyTorch) que mide el estilo visual de un vídeo corto en 11 componentes.

| Tomado                                                                                                                                   | Dónde vive aquí                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Modelo de pieza: `headline` + `specs` + `rules` + `data`                                                                                 | `PiezaEstilo` en `lib/social/reel-style.ts`                          |
| Cortes: histograma HSV 12x4x4 por mitad superior/inferior/completo + Bhattacharyya, umbrales 0,38/0,38/0,33, picos con separación mínima | `histogramaHsv`, `bhattacharyya`, `picos`, `analizarFotogramas`      |
| Ritmo: plano mediano <1,2 s muy rápido · <2,2 rápido · <4 constante · resto lento; cortes en 0-3 s; cortes sobre palabra (±0,12 s)       | `velocidadMontaje`, `resumirMontaje`                                 |
| Flash blanco por pico de luma (+45 y >170)                                                                                               | `analizarFotogramas`                                                 |
| Grado de color: percentiles de L* en Lab, saturación, calidez, tinte de sombras/luces                                                    | `medirGrado`, `piezaColor`                                           |
| Librería + combinar piezas en un estilo + exportar guía                                                                                  | `lib/social/mi-estilo-store.ts`, `components/social/MiEstiloBar.tsx` |

**No portado** (necesita recortar a la persona, detectar caras o leer el texto en pantalla, que no cabe en el
navegador sin modelos pesados): encuadre de la persona, tipografía y color de subtítulos, B-roll y su
posición, set y luces. Ver §6.

### youtube-agent-skill — `Jakeschincariol/youtube-agent-skill`

11 skills de Claude para un canal de YouTube, con 6 herramientas en Python.

| Tomado                                                                                     | Dónde vive aquí                                                |
| ------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| `hookscore.py`: 5 propiedades, veredicto = 60% media + 40% la peor                         | `lib/content/hookscore.ts` (léxico **español**)                |
| `hooks.json`: 21 fórmulas de hook                                                          | `FORMULAS` en `lib/content/hookscore.ts` (patrones en español) |
| `title.py`: cortes 40/60/100, cifra, vaguedad, ≤2 mayúsculas, arranque, miniatura ≠ título | `lintTitulo` en `lib/youtube/packaging.ts`                     |
| `yt-seo`: las 2 primeras líneas son el snippet; etiquetas casi no cuentan                  | `paqueteShort` (sin etiquetas, máx. 3 hashtags)                |
| `swipe.py`: múltiplo sobre la mediana del **propio** canal, solo con ≥4 vídeos             | `MIN_POSTS_MEDIANA` en `lib/social/intelligence.ts`            |

Las 11 skills están instaladas tal cual en `.claude/skills/yt-*` (con su LICENSE) para cualquier sesión de
Claude Code en este repo: `/yt-script`, `/yt-package`, `/yt-seo`, `/yt-viral`, `/yt-retention`, `/yt-edit`,
`/yt-shorts`, `/yt-chapters`, `/yt-comment`, `/yt-plan`, `/yt-audit`. Todas leen un perfil de voz:
plantilla en `.claude/youtube/voice.template.md` (copiar a `~/.claude/youtube/voice.md` y rellenar).

## 3. Flujo de datos

```
Transcribir (POST /instagram/transcribe)
  └─ Groq Whisper verbose_json + timestamps por palabra  (lib/ai/groq.ts · transcribeAudioDetallado)
       └─ ai_analysis.medicion = { duracion, palabras[] }          ← lo firma el servidor, nunca la IA
       └─ analyzeReel(transcripción temporizada + medido)          ← beats con segundos, ángulo, conciencia, LF8, reglas
Medir montaje y color (navegador)
  └─ fetch del vídeo → Blob → <video> → canvas 54x96 a 8 fps     (lib/social/medir-video.ts)
       └─ analizarFotogramas → POST /instagram/estilo (valida)    → ai_analysis.estilo_visual
Pintar
  └─ piezasDelReel(ai_analysis) deriva las piezas de la medición BRUTA (los umbrales pueden cambiar sin re-medir)
Mi estilo
  └─ localStorage por subcuenta → guía Markdown/JSON · «Enviar a estilo de guiones» → app_settings.ig_style_prompt
Copia IG → YouTube (dentro del sync de Instagram; apagada de fábrica)
  └─ integration_settings.YOUTUBE_COPIAR_REELS = '1' → solo reels publicados desde que se activó
  └─ paqueteShort(caption, permalink, ai_analysis) → título por candidatos + descripción → videos.insert
```

**Sin migración**: todo va dentro del JSONB `ai_analysis` existente (`ig_media`, `ig_competitor_media`).

## 4. Decisiones (y por qué)

1. **Píxeles en el navegador, no en el servidor.** No hay ffmpeg/Python en Vercel y el free tier no
   admite procesar vídeo en la función (`docs/FREE_TIER_OPERATIONS.md`). Coste de servidor: cero.
2. **El vídeo se descarga como Blob antes de medir.** Un `blob:` URL siempre se puede recorrer; sin eso,
   un servidor sin `Range` deja el seek en 0 y se medía «cero cortes» en silencio (bug encontrado en la
   prueba real, ver §5). Si aun así un seek no llega, se lanza error, no se mide el fotograma equivocado.
3. **Se guarda la medición bruta, no las piezas.** Cambiar un umbral no obliga a re-medir nada.
4. **Medido vs estimado siempre visible.** La IA nunca firma como medido algo que infirió; la nota del
   hook se etiqueta «heurística».
5. **Packaging determinista, sin IA, en el cron.** Mismo resultado siempre, coste cero, y la misma función
   pinta la vista previa en la UI: lo que ves es lo que se sube.
6. **El CTA de ManyChat se traduce, no se copia.** «Comenta CLASE» en YouTube no dispara nada: la
   descripción dice que el recurso está en Instagram y enlaza al reel original.
7. **Mi estilo en localStorage** (como el original). Lo que debe durar se exporta o se envía al estilo de
   guiones, que sí está en servidor. Persistirlo por subcuenta exigiría tabla nueva (DDL → confirmación).

## 5. Estado de verificación

`INSPECTED` = revisado el código · `TESTED` = test automático · `VERIFIED` = comprobado funcionando de verdad.

| Pieza                                                    | Estado               | Evidencia                                                                                                                                                                                                   |
| -------------------------------------------------------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Motor de medición (cortes, color, flash, habla, hook)    | TESTED               | `tests/reel-style.test.mjs` (15)                                                                                                                                                                            |
| Medición en navegador sobre un vídeo real                | VERIFIED (sintético) | Chromium: cortes 2,0 / 3,5 / 3,75 s para reales 2,0 / 3,5 / 3,7; flash bien clasificado; 30 s medidos en 16 s headless                                                                                      |
| Error de CORS / enlace caducado                          | VERIFIED (sintético) | Origen sin CORS → mensaje accionable, no «cero cortes»                                                                                                                                                      |
| Hookscore español + 21 fórmulas                          | TESTED               | `tests/hookscore.test.mjs`                                                                                                                                                                                  |
| Packaging de Shorts                                      | TESTED               | `tests/youtube-packaging.test.mjs`                                                                                                                                                                          |
| Radar ≥4 posts + fórmula                                 | TESTED               | `tests/social-intelligence.test.mjs`                                                                                                                                                                        |
| Render de las vistas nuevas                              | VERIFIED (aislado)   | Componentes renderizados con el CSS real del proyecto en Chromium, sin errores de consola; tokens `--brand-500` confirmados por `getComputedStyle`                                                          |
| Groq devuelve timestamps por palabra                     | **INSPECTED**        | Contrato de la API revisado; no se llamó a Groq real (sin clave en el entorno)                                                                                                                              |
| Pantallas con sesión real en la app                      | **PENDIENTE**        | Supabase no accesible desde el entorno de desarrollo                                                                                                                                                        |
| Primer Short subido con el packaging nuevo               | **PENDIENTE**        | Lo hará el próximo cron                                                                                                                                                                                     |
| Secciones Vídeos cortos y Long form (7 pantallas)        | VERIFIED (aislado)   | Renderizadas en Chromium con datos simulados y el CSS real: sin errores de consola, sin scroll horizontal a 390 px; estado «sin conectar» comprobado. Las capturas destaparon y arreglaron 4 cosas (ver §7) |
| Estructura, menú y permisos de las secciones             | TESTED               | `tests/secciones-video.test.mjs`                                                                                                                                                                            |
| Revisión de long form (capítulos, descripción, múltiplo) | TESTED               | `tests/youtube-long-form.test.mjs`                                                                                                                                                                          |
| Lectura real del canal (`GET /youtube/videos`)           | **INSPECTED**        | Llamadas de la Data API revisadas; sin canal conectado en el entorno de desarrollo                                                                                                                          |

## 6. Checklist pendiente

Marca cada punto cuando esté hecho (con fecha). Lo verificable en producción va primero.

- [ ] **Transcribir un reel en producción** y comprobar que `ai_analysis.medicion.palabras` llega con tiempos
      (si llega vacío, Groq no devolvió `words`: el análisis sigue funcionando sin piezas de audio).
- [ ] **Pulsar «Medir montaje y color»** en un reel ya transcrito (vídeo en Supabase Storage) y confirmar
      que mide sin error de CORS.
- [ ] **Revisar el primer Short que suba el cron**: título ≤60 caracteres, sin emojis ni hashtags, CTA
      traducido en la descripción, un solo `#shorts`.
- [ ] **Radar**: esperar menos badges de outlier (los de creadores con <4 posts eran ruido). Si molesta,
      ampliar la muestra por creador en el radar automático, no bajar el umbral.
- [ ] **Calibrar el hookscore en español** con datos propios: hooks de los 8 reels con más y menos views
      del canal; ajustar léxico si no separa (el original admite que apenas separa éxitos de fallos del mismo
      creador).
- [ ] **Rellenar `voice.md`** para las skills `yt-*` (plantilla en `.claude/youtube/voice.template.md`).
- [ ] Siguiente iteración (no hecho): lista de cortes de edición (silencios, muletillas, repeticiones) a
      partir de las palabras con tiempo — port de `yt-edit/deadair.py`.
- [ ] Siguiente iteración (no hecho): retención real de los Shorts (YouTube Analytics API, requiere scope
      nuevo de OAuth) — port de `yt-retention`.
- [ ] Decisión: ¿persistir «Mi estilo» en servidor por subcuenta? Requiere tabla nueva (DDL con confirmación).
- [ ] **Abrir Long form con el canal conectado** y comprobar que salen los vídeos de más de 3 min con views,
      miniatura y revisión. Si sale «YouTube rechazó la conexión», reconectar en Integraciones.
- [x] Decisión (24-dic-2026): el rol **Editor** ve Vídeos cortos y Long form. No sincroniza, no borra competidores y no
      publica.
- [ ] Siguiente iteración (no hecho): retención por vídeo en Long form con YouTube Analytics (el scope
      `yt-analytics.readonly` ya se pide al conectar) — port de `yt-retention`.

## 7. Secciones Vídeos cortos y Long form (27-nov)

Mismo patrón visual que Instagram para que las tres se usen igual: **pestañas con URL propia arriba →
cabecera (icono + título + una frase de para qué sirve + acciones) → fila de KPIs → contenido**, y en las
herramientas, **tres pasos numerados de «cómo funciona»** para que la primera visita no necesite manual.
Piezas comunes en `components/video/SeccionVideo.tsx` (`LayoutSeccion`, `CabeceraPagina`, `Kpi`,
`ComoFunciona`, `ChipNota`). Colores de nota: packaging 80/60; hook 72/55 (escala del hookscore original).

| Ruta                                        | Pantalla                                                                                                                                         | Fuente de datos                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `/videos-cortos`                            | Rendimiento: reels + Shorts en tarjetas (views IG/YT, nota del hook, ritmo de montaje), filtros y orden, «Ver estilo» / «Analizar»               | `ig_media` (REELS) + `youtube_uploads`                                                                            |
| `/videos-cortos/estilo`                     | Mi estilo a página completa: 6 huecos (llenos o «elegir de un vídeo») + acciones                                                                 | localStorage por subcuenta                                                                                        |
| `/videos-cortos/youtube`                    | Shorts en YouTube: publicados, en cola (con título/descripción que llevarán) y fallidos con su error                                             | `youtube_uploads` + `ig_media`                                                                                    |
| `/videos-cortos/hooks` y `/long-form/hooks` | Probar hooks: varios a la vez, nota, 5 propiedades, fórmula, arreglo; las 21 fórmulas desplegables                                               | navegador (sin coste)                                                                                             |
| `/long-form`                                | Rendimiento: vídeos >3 min del canal, ×mediana (≥4 vídeos), nota de packaging, «Arregla esto primero», detalle con buscador simulado y capítulos | `GET /api/[tenant]/evergreen/youtube/videos` (conexión «youtube», solo lectura, 3 unidades de cuota, caché 5 min) |
| `/long-form/titulos`                        | Título y miniatura: varios títulos + texto de miniatura, cortes móvil/escritorio, fallos y aciertos                                              | navegador (sin coste)                                                                                             |

**Gráficas (28-nov)** — para que las secciones sean igual de visuales que Instagram (que tiene tarjetas de
plataforma y gráficas de crecimiento). Todas en `components/video/GraficasVideo.tsx`, mismo `ChartCard`, ejes y
tooltip que Instagram, tokens `--brand-500/--brand-300/--destructive` (nunca hex), eje en cero, línea de
referencia en vez de doble eje, % en la leyenda y **una frase de conclusión** sobre cada gráfica:

| Pantalla          | Gráfica                                                                                     | Qué responde                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Vídeos cortos     | Tarjetas de plataforma Todas · Instagram · YouTube Shorts (filtran todo, como en Instagram) | ¿Dónde están mis views?                                                             |
| Vídeos cortos     | Views de los 12 últimos, apiladas IG + YT                                                   | ¿Cuál rindió más y cuánto aporta YouTube?                                           |
| Vídeos cortos     | Nota del hook vs views (dispersión, referencia en 55)                                       | ¿Rinden más mis hooks con más nota? (correlación, no causa; con ≥2 vídeos por lado) |
| Shorts en YouTube | Views de los 12 últimos Shorts                                                              | ¿Qué Short funcionó?                                                                |
| Long form         | Views por vídeo con la mediana como línea; los ≥2× destacados y con su «3,5×» encima        | ¿Qué vídeo estudiar?                                                                |
| Long form         | Estado del packaging: título / descripción / capítulos apilado bien-mejorable-arreglar      | ¿Qué está más roto en el canal?                                                     |

Verificado en Chromium: rellenos resueltos a los tokens (`getComputedStyle`), sin errores de consola, sin scroll
horizontal a 390 px. Ojo al revisar capturas: una captura de página completa redimensiona la ventana y reinicia la
animación de entrada de Recharts (barras vacías en la foto, no en la app).

**Encontrado y corregido al verificar el render** (todo con test de regresión):

1. Una medición guardada con cortes pero sin transiciones tumbaba la página de Mi estilo → la pieza se omite.
2. «Arregla esto primero» daba como motivo el corte en móvil (el fallo más leve) → fallos por gravedad.
3. El tema de la IA («Responder leads con IA») ganaba como título del Short a un caption que engancha → el tema
   solo es título si no hay hook ni caption.
4. Empate en el linter de título entre un hook flojo y un buen caption → desempata la nota del hook.

**Permisos**: las dos secciones cuelgan del departamento marketing (roles de liderazgo + marketing). El rol
Editor también las ve desde el 24-dic-2026 (§6).
