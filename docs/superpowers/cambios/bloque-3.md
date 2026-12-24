# Bloque 3 — Fichas de cambio: contenido

Preparado y **aprobado por el dueño el 2026-12-24**. Construido y TESTED en local con datos inventados; **sin publicar**: la
publicación necesita su propio sí. Diseño: sección 7.
INSPECTED en el código y en la base de datos (solo lectura). Las imágenes son capturas de la app en local con la
propuesta montada encima; los datos que se ven son inventados.

**Se conserva:** menú con sus 12 entradas, pestañas, iconos, colores y todas las columnas. Sin permisos nuevos.

## Qué pasa hoy

- El tablero de Contenido tiene 0 piezas y 0 borradores en todas las subcuentas.
- Hay 323 publicaciones de otros creadores guardadas; 16 de los últimos 90 días duplican, como mínimo, lo normal de su
  creador. Ninguna se ve: el radar solo enseña las últimas 48 horas.
- La lectura diaria falla desde el 2026-12-06: el proveedor ha agotado su límite mensual. La pantalla no lo dice.
- Ninguna de esas publicaciones tiene transcripción.
- Una referencia solo llega al tablero desde Competidores y, para administración y marketing, desde Rendimiento. Radar y
  Analizar reel no llevan a ningún sitio.

## Por rol

| Rol              | Lo que se pregunta                              | Qué le resuelve                                             | Evidencia |
| ---------------- | ----------------------------------------------- | ----------------------------------------------------------- | --------- |
| Guionista        | ¿Qué ha funcionado ya y cómo hago mi versión?   | F-01 y F-02: la referencia no se pierde al escribir         | Alta      |
| Editor           | ¿Qué pieza está lista y qué falta en las demás? | F-04: «Lista para editar» a la vista                        | Baja      |
| Marketing        | ¿Qué se produce y qué está parado?              | F-04 y F-05: cantidad por fase y resultado de lo publicado  | Media     |
| Dirección        | ¿Esto funciona? ¿Se ha roto algo?               | F-03 y F-05: aviso del radar y rendimiento junto a la pieza | Media     |
| Resto del equipo | No entra en estas pantallas                     | Sin cambios                                                 | —         |

## F-01 · «Hacer mi versión» en toda referencia

- **Antes:** en el radar solo se puede abrir el reel fuera de la app. En Analizar reel, el recorrido acaba en el análisis.
- **Después:** el mismo botón en Radar, Analizar reel, Competidores y Rendimiento abre un único editor: a la izquierda, la
  referencia; a la derecha, tu gancho, tu guion, formato, testimonio y editor. Se guarda en Contenido como Idea, o como
  Guionizado si el guion está listo.
- La puntuación del gancho es la regla que ya usa «Probar hooks», sin IA. El borrador con IA solo se pide al pulsar.
- Sin transcripción se enseña el texto de la publicación y se dice que falta; no se inventan las partes.
- Si la referencia ya está en el tablero, el botón pasa a «Ya en Contenido» con su fase y abre esa pieza.

![Editor](img/f-02-hacer-mi-version.png)

## F-02 · Aprobar un borrador crea la pieza

- **Antes:** «Aprobar» solo cambia una etiqueta; el guion se queda en la cola diaria y hay que copiarlo a mano.
- **Después:** crea la pieza en Contenido como Guionizado, con guion, referencia y testimonio. Aprobar dos veces no duplica.

## F-03 · El radar dice cuándo está parado

- **Antes:** pantalla vacía con «Todavía no hay señal suficiente», aunque el motivo sea otro.
- **Después:** aviso con la fecha y el motivo. Sin publicaciones recientes, enseña lo que más destacó en 90 días, y el título
  lo dice. Si hay datos de 24 o 48 horas, se ve como ahora.

| Antes                              | Después                                |
| ---------------------------------- | -------------------------------------- |
| ![Antes](img/f-00-radar-antes.png) | ![Después](img/f-01-radar-despues.png) |

## F-04 · El tablero dice qué falta

- **Antes:** el estado está al final de la tabla, fuera de la vista; hay que abrir cada pieza para saber si está lista.
- **Después:** cantidad por fase arriba (al pulsar, filtra), miniatura de la referencia, estado a la vista y «Qué falta»:
  guion, grabar, editor, o «Lista para editar». Las 12 columnas siguen y se eligen igual.
- «Lista para editar» sale con guion y estado Grabado. La app no sabe si el material está subido; no se afirma.

| Antes                                | Después                                  |
| ------------------------------------ | ---------------------------------------- |
| ![Antes](img/f-03-tablero-antes.png) | ![Después](img/f-04-tablero-despues.png) |

## F-05 · Lo publicado enseña su resultado

- **Antes:** el enlace de nuestro reel es un texto; el rendimiento está en otra pantalla.
- **Después:** al pegarlo, si es de la cuenta conectada, salen sus visualizaciones y cuánto se aparta de lo normal de la
  cuenta. Con menos de 4 publicaciones de base, no se compara.

## F-06 · El tablero carga menos

- **Antes:** trae todas las piezas con guion y transcripción completos.
- **Después:** trae la lista sin los textos largos, por páginas; el texto completo se pide al abrir la pieza. Sin cambio visual.

## Fuera de este bloque

- Subir el límite del proveedor: gasto, lo decide el dueño.
- Acceso del editor a Vídeos cortos: permiso, sin evidencia suficiente.
- Acceso del editor a Competidores y Analizar reel: ya hoy recibe «No autorizado» aunque la pantalla se le abre.

## Al construirlo

- El editor crea las piezas a su nombre y no ve las de otros: para él, «Ya en Contenido» solo cuenta las suyas.
- La transcripción de Competidores y Rendimiento se pide con un botón; antes se lanzaba sola al abrir el generador.
- Los colores de Estado se leían mal en tema claro; corregido.
