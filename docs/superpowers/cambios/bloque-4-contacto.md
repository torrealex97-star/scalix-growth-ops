# Bloque 4 — Fichas de cambio: el contacto en el CRM

Preparado el 2026-12-24. **Aprobado por el dueño el 2026-12-24 y construido; sin publicar.** Diseño: sección 8. INSPECTED en el
código y en la base de datos (solo lectura, cifras agregadas). Las imágenes son la app en local con datos inventados.

**Se conserva:** menú, pestañas del CRM y todas las pestañas de la ficha, con sus nombres, iconos y colores.

## Qué pasa hoy

- 1.301 contactos y 1.040 citas, pero 0 notas y 21 actividades, 20 de ellas «cita agendada». La ficha se mira; no se
  trabaja en ella.
- Las 55 personas con una venta activa tienen una etiqueta distinta de «Venta». De las 829 con cita, 595 siguen en
  «Registrado».
- «Intentos de contacto» sale a 0 en todos: nada en la app lo actualiza.
- 65 contactos tienen conversación (291 mensajes). No se ven en su ficha.
- La ficha no tiene botones para llamar ni escribir, y abre en 19 datos, muchos vacíos.
- Al volver a la lista se pierden la búsqueda y los filtros.

## Por rol

| Rol                                                 | Lo que se pregunta                          | Qué le resuelve                                        | Evidencia  |
| --------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------ | ---------- |
| Setter                                              | ¿A quién contacto y cuántas veces van?      | G-02, G-03 y G-07                                      | SOP        |
| Triager y cold caller                               | ¿Qué sé de esta persona antes de llamar?    | G-01 y G-02                                            | SOP setter |
| Closer                                              | ¿Con quién hablo y qué dinero hay a medias? | G-01, G-04 y G-06: lo que dijo y respondió, junto      | SOP        |
| Manager comercial                                   | ¿El setter insistió o no?                   | G-03: intentos reales por contacto                     | SOP        |
| CEO y Growth Operator                               | ¿Puedo fiarme del estado?                   | G-05                                                   | Datos      |
| Colaboradora                                        | ¿En qué punto está mi contacto?             | G-05; sigue viendo solo lo suyo, en lectura            | Código     |
| Customer success                                    | ¿Qué compró y qué se habló?                 | G-01; sin mensajes, porque hoy no tiene acceso a ellos | Código     |
| Marketing, media buyer, finanzas, gestoría y editor | No abren esta ficha                         | Sin cambios                                            | Código     |

## G-01 · Actividad y datos juntos

- **Antes:** la ficha abre en «Información»; al pasar a «Timeline» los datos desaparecen.
- **Después:** abre en «Timeline», con una columna fija a la derecha: contacto, lo que respondió y de dónde viene. En
  móvil la columna va debajo. «Información» sigue con todos los campos.

| Antes                                 | Después                                   |
| ------------------------------------- | ----------------------------------------- |
| ![Antes](img/g-01-contacto-antes.png) | ![Después](img/g-02-contacto-despues.png) |

![Móvil](img/g-03-contacto-movil.png)

## G-02 · Llamar, escribir y agendar desde arriba

- **Antes:** teléfono y email son texto: hay que copiarlos.
- **Después:** botones Llamar, WhatsApp, Email y Agendar, y al lado del nombre, quién es su setter y su closer. Si falta
  el dato, el botón no sale. WhatsApp abre la aplicación; la app no envía nada sola.

## G-03 · Registrar el intento donde se trabaja

- **Antes:** solo se puede desde la tarjeta de una cita. Un lead sin cita no tiene dónde.
- **Después:** una caja arriba de la actividad para nota o intento, con canal y resultado, y «2 de 7 intentos». Son las
  mismas opciones que en la agenda. El contador cuenta llamadas y mensajes salientes registrados.

## G-04 · Mensajes en la actividad, y filtros

- **Antes:** hay que salir a Conversaciones y buscar a la persona.
- **Después:** los mensajes salen por fecha con lo demás, agrupados por conversación. Filtros: Todo, Mensajes, Llamadas,
  Citas, Dinero y Notas. Los ve quien la base de datos ya deja leerlos.

## G-05 · El estado dice la verdad

- **Antes:** la etiqueta se pone una vez y no se corrige al asistir ni al comprar.
- **Después:** ficha y lista calculan el estado con las citas y ventas reales: Registrado, Agendado, No asistió,
  Asistió · sin venta, Reserva o Venta. Un descarte puesto a mano se respeta. No se reescriben datos guardados. Una
  reserva sin completar no es una venta (`docs/MONEY.md`, D8).

## G-06 · El closer ve las respuestas del formulario

- **Antes:** en la pestaña «Formularios» el closer y el setter reciben un error de permiso.
- **Después:** closer, setter, triager y cold caller ven las respuestas de los contactos que ya pueden abrir, solo lectura.
- **Es un permiso nuevo.** No abre el módulo de Formularios ni las respuestas de otras personas.

## G-07 · Volver a la lista en el mismo punto

- **Antes:** al volver, la lista empieza de cero.
- **Después:** conserva búsqueda, filtros y posición.

## G-08 · Permisos de edición del contacto

- Revisión de permisos, sin cambio visual. El detalle se ha dado al dueño por privado y se documentará aquí cuando esté
  publicado.

## Sin decidir

- **Seguimiento con fecha y hora:** es el mayor miedo del closer y hoy solo se guarda la etapa. Necesita una columna nueva
  en la base de datos; irá con Agendas y Seguimiento, con ficha propia.
- **Orden del bloque 4:** el diseño empezaba por ventas y cobros. Se adelanta la ficha del contacto; ventas va después.

## Al construirlo

- La lista pedía los contactos sin paginar y la base de datos corta en 1.000 filas: con más contactos, faltaban en la
  lista y al buscar. Ahora se leen todos.
- El estado y el número de intentos se calculan en el servidor: closer y setter solo pueden leer sus propias ventas y
  actividades. Solo sale la etiqueta, sin importes ni quién vendió.
- La reagenda automática apunta una «llamada» que nadie hizo: no cuenta como intento.
- En la lista, los filtros de estado a cero no se muestran.
