# Bloque 0 — Fichas de cambio

Formato: sección 14 del diseño `docs/superpowers/specs/2026-12-24-app-lista-para-vender-design.md`.
El 2026-12-24 el dueño dio paso a empezar. **Construido** no es **publicado**: publicar lleva su propio sí.

**Causa común de C-01 a C-07.** La app guarda sin decir a qué subcuenta pertenece el dato. La base de datos lo exige y
rechaza el guardado (esquema de producción consultado el 2026-12-24; pendiente de reproducir en navegador; la prueba ya está escrita). El arreglo
es enviar la subcuenta activa. No cambia el aspecto, los permisos ni el esquema. **Marcha atrás:** revertir el PR; lo ya
guardado se conserva.

| Ficha                                | Quién y cuándo                                                       | Antes                                                      | Después                                         | Efectos en otras partes                                                                                                                                                                | Decisión                 |
| ------------------------------------ | -------------------------------------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| **C-01** Nueva pieza de contenido    | Marketing o editor, al apuntar una idea                              | Rellena el formulario, pulsa crear y sale «Error al crear» | La pieza se crea y aparece en «Idea»            | Ninguno                                                                                                                                                                                | Construido, sin publicar |
| **C-02** Guardar guion como idea     | Marketing, al revisar un guion de la IA                              | El guion se genera, pero no llega a Ideas                  | Llega a Ideas con guion, transcripción y enlace | Ninguno                                                                                                                                                                                | Construido, sin publicar |
| **C-03** Crear contrato de alumno    | Dirección, tras una venta (customer success, cuando se apruebe C-14) | «Error al crear»                                           | El contrato queda en la lista con su estado     | Se podrá marcar y seguir como los importados                                                                                                                                           | Construido, sin publicar |
| **C-04** Crear campaña a mano        | Marketing, al registrar un canal sin conexión                        | «Error al crear»                                           | La campaña se crea                              | **Dinero:** si lleva inversión, se apunta también como gasto de publicidad del mes. Ese código ya existe, pero hoy no se llega a él. Bajará el beneficio y subirá el gasto en Finanzas | Construido, sin publicar |
| **C-05** Nota rápida en contactos    | Setter o closer, entre llamada y llamada                             | «No se pudo guardar la nota» y se pierde contexto          | La nota queda en el contacto                    | La verá quien ya podía ver las notas de ese contacto                                                                                                                                   | Construido, sin publicar |
| **C-06** Crear objetivo              | Dirección, al fijar el mes                                           | Sale un error técnico                                      | El objetivo se crea                             | Los paneles que comparan con objetivo empezarán a enseñarlo                                                                                                                            | Construido, sin publicar |
| **C-07** Guardar vista del dashboard | Dirección, tras ajustar filtros                                      | No pasa nada y **no avisa**                                | La vista se guarda y queda seleccionada         | Ninguno                                                                                                                                                                                | Construido, sin publicar |

## Repaso por rol

Quién puede hacer de verdad cada alta, según las políticas de producción (leídas el 2026-12-24) y las pantallas que
abre cada rol. «—» = no llega a esa pantalla.

| Rol                               | Pieza C-01      | Guion C-02    | Contrato C-03           | Campaña C-04                    | Nota C-05            | Objetivo C-06 | Vista C-07            |
| --------------------------------- | --------------- | ------------- | ----------------------- | ------------------------------- | -------------------- | ------------- | --------------------- |
| CEO / dirección (admin, director) | Sí              | Sí            | Sí                      | Sí, con gasto                   | Sí                   | Sí            | Sí                    |
| Manager                           | **Rechazada**   | **Rechazada** | **Rechazada**           | **Rechazada**                   | Sí                   | **Rechazada** | Sí                    |
| Marketing / media buyer           | Sí              | Sí            | —                       | Campaña sí, **gasto rechazado** | —                    | —             | —                     |
| Editor                            | Sí, a su nombre | **Rechazada** | —                       | —                               | —                    | —             | —                     |
| Setter, closer                    | —               | —             | —                       | —                               | Sí                   | —             | Sí                    |
| Triager, cold caller y su manager | —               | —             | —                       | —                               | Sí                   | —             | —                     |
| Colaboradora                      | —               | —             | —                       | —                               | Sí, en sus contactos | —             | Tiene su propio panel |
| Customer success                  | —               | —             | **No abre la pantalla** | —                               | —                    | —             | —                     |
| Adscripción                       | —               | —             | —                       | **Rechazada**                   | —                    | —             | —                     |
| Cobros, finanzas / gestoría       | —               | —             | —                       | —                               | —                    | —             | —                     |

Finanzas no guarda nada aquí, pero sufre C-04: si el gasto no llega, su resultado sale mejor de lo real. Los casos en
negrita no los arregla este bloque tal como se aprobó; van en las fichas C-11 a C-14.

**Corrección a C-04.** La ficha decía que la inversión se apuntaría como gasto. Solo es cierto para dirección: la base
de datos no deja a marketing escribir gastos. Arreglar C-04 sin C-09 cambiaría un error visible por uno oculto. Por eso
van juntas.

## C-08 · Avisar cuando no se guarda una vista

- **Quién:** dirección, al guardar una vista del dashboard.
- **Antes:** si falla, la pantalla se queda igual. La persona cree que lo ha guardado.
- **Después:** sale el aviso de error habitual de la app: «No se pudo guardar la vista. Inténtalo de nuevo.»
- **Imagen:** ![Antes y después de C-08](img/c-08.png)
- **Decisión:** aprobado el 2026-12-24. Construido, sin publicar.

## C-09 · Avisar cuando el gasto de una campaña no se apunta

- **Quién:** marketing, al crear una campaña con inversión.
- **Antes:** si la campaña se crea pero su gasto no llega a Finanzas, la app dice solo «Campaña creada».
- **Después:** «Campaña creada, pero su gasto no está en Finanzas. Pide a dirección que pulse “Contabilizar en gastos”.»
- **Texto corregido:** antes le decía a marketing que pulsara ese botón, pero a marketing también se lo rechaza.
- **Por qué:** sin aviso, el beneficio sale mejor de lo real y nadie lo sabe.
- **Imagen:** ![Antes y después de C-09](img/c-09.png)
- **Decisión:** aprobado el 2026-12-24. Construido junto con C-04, sin publicar.

## C-10 · Prueba automática para que no vuelva a pasar

- **Quién:** nadie lo ve en la app.
- **Antes:** la prueba actual revisa lecturas y borrados, no altas. Por eso se colaron las siete.
- **Después:** si alguien programa un guardado sin subcuenta, la revisión automática lo bloquea antes de publicar.
- **Decisión:** construido. Detectó las siete altas y ninguna más; siete altas de servidor que construyen la fila en otra
  función se revisaron una a una y constan como excepción con su motivo.

# Hallazgos nuevos, sin construir

## C-11 · Botones que la app enseña y la base de datos rechaza

- **Quién:** manager (contenido, guiones, contratos, campañas y objetivos) y adscripción (campañas).
- **Antes:** ven el botón, rellenan el formulario y reciben un error.
- **Después, opción A (recomendada):** el manager puede crear contenido, campañas, contratos y objetivos de su equipo;
  adscripción deja de ver «Nueva campaña».
- **Después, opción B:** se ocultan los botones a los dos.
- **Efectos:** la opción A cambia permisos y necesita migración, con su propia confirmación. No da acceso a gastos.
- **Alcance de la migración:** crear y editar; no borrar. En contratos, solo los de alumno. Gastos no se toca. Además le
  deja **ver** las piezas de contenido, que hoy tampoco puede. Ensayada con reversión antes de aplicarla.
- **Gasto de sus campañas:** aprobado; se apunta solo, como el de marketing. Sigue sin poder editar gastos.
- **Decisión:** opción A aprobada para el manager el 2026-12-24. Migración **aplicada en producción** el mismo día. «Nueva campaña»
  oculta a adscripción y a cualquier rol al que la base de datos se la rechaza: aprobado y construido, sin publicar.

## C-12 · El editor puede guardar un guion como idea

- **Antes:** la base de datos solo le deja crear piezas a su nombre, y el guardado del guion no pone responsable: falla.
- **Después:** queda asignado a él, igual que en «Nueva pieza». Sin cambio de permisos ni de aspecto.
- **Decisión:** aprobado el 2026-12-24. Construido, sin publicar.

## C-13 · Formación: cada manager edita la de su equipo

- **Petición del dueño (2026-12-24):** managers y administradores ven, crean y editan los SOPs y vídeos de su equipo o
  departamento; los demás roles entran a aprender lo que les toca.
- **Antes:** cada persona ya ve los cursos de su rol. Solo edita quien administra la subcuenta; un manager no puede.
- **Después:** el manager gestiona los cursos de los roles de su departamento; los de otros departamentos y los de «todo
  el equipo» siguen siendo de administración. El manager de cold calling, solo los de cold calling.
- **Decidido (2026-12-24):** cada manager edita solo su departamento.
- **Cómo se asigna:** administración lo elige en Usuarios, en un campo nuevo que solo sale con el rol Manager. La base de
  datos ya tiene dónde guardarlo (`dept_overrides`): no hace falta migración.
- **Sin departamento asignado:** el manager no edita formación.
- **Lo que ve no cambia:** asignar departamento no le quita ni le añade pantallas del menú.
- **Corrección:** se dijo que dirigir Marketing daría permiso para editar testimonios. No cambia nada: cualquier manager ya
  puede.
- **A quién afecta hoy:** a nadie. No hay managers dados de alta ni departamentos asignados.
- **Imagen:** ![Antes y después de C-13](img/c-13.png)
- **Decisión:** imagen aprobada el 2026-12-24. Construido, sin publicar.

## C-14 · Customer success no abre Contratos

- **Antes:** la base de datos le permite crear contratos de alumno, pero su menú no incluye la pantalla. En el SOP, su
  alta de alumno pasa por contrato y firma.
- **Después:** ve Contratos (los de alumno, no los confidenciales del equipo).
- **Fallo de seguridad encontrado:** la base de datos permitía a customer success leer, cambiar y borrar también los
  contratos **de equipo**, y la pantalla de contratos de alumnos no los separaba. Cerrado.
- **Orden seguido:** primero la migración que se lo impide (**aplicada en producción** el 2026-12-24), después la pantalla.
- **Corrección:** se dijo que customer success no veía Contratos en su menú. Es así por defecto, pero esa página se puede
  asignar a mano, y con ella la pantalla sí mostraba los contratos de equipo. Ahora no los entrega ni la base de datos ni
  la pantalla. Afecta a todos los roles: los de equipo solo salen en «Contratos de equipo».
- **Quien «también es CSM»** (p. ej. un closer) no recibe esta pantalla: la base de datos se la daría vacía.
- **Imagen:** ![Antes y después de C-14](img/c-14.png)
- **Decisión:** imagen aprobada el 2026-12-24. Construido, sin publicar.

## C-15 · El mismo aviso al editar el gasto de una campaña

- **Quién:** marketing, al actualizar el gasto real de una campaña que ya existe.
- **Antes:** la app dice «Datos actualizados», pero la base de datos rechaza el gasto y Finanzas se queda con el anterior.
- **Después:** «Datos actualizados, pero su gasto no está al día en Finanzas», con la misma indicación que C-09.
- **Por qué:** es el mismo problema que C-09; la ficha solo cubría la creación.
- **Imagen:** el mismo aviso ámbar de C-09, con ese texto.
- **Cambio del dueño:** mejor que se haga solo. El gasto de una campaña manual pasa a Finanzas al crearla o editarla,
  también si lo hace marketing. Marketing sigue sin poder escribir gastos: lo apunta el servidor con el importe de la
  campaña guardada. El aviso queda solo para cuando falla.
- **Sin contar dos veces:** el formulario pide el gasto acumulado, y antes se cargaba entero en cada mes. Ahora a cada mes le
  toca el acumulado menos lo ya apuntado: 300 € en noviembre y 500 € en diciembre son 200 € en diciembre.
- **Si el acumulado baja** de lo ya apuntado en meses anteriores, no se inventa un gasto negativo: sale el aviso.
- **Meta no cambia:** ya se apunta sola, mes a mes. Hoy todas las campañas son de Meta: no hay datos que corregir.
- **Decisión:** aprobado el 2026-12-24 con un cambio del dueño: que se haga solo. Construido, sin publicar.
- **C-04, corregido el 2026-12-24:** una campaña creada sin fecha de inicio se guardaba,
  pero no salía en la lista de «este mes». Ahora cuenta su fecha de creación.

## C-16 · «Contabilizar en gastos» en campañas de Meta

- **Quién:** dirección.
- **Antes:** la sincronización apunta el gasto real del mes; ese botón lo sustituye por el total histórico de la campaña.
  Hasta la siguiente sincronización, el beneficio sale peor de lo real. No hay rastro de que haya pasado.
- **Después:** el botón no sale en campañas de Meta, porque ya se apuntan solas.
- **Imagen:** ![Antes y después de C-16](img/c-16.png)
- **Decisión:** imagen aprobada el 2026-12-24. Construido, sin publicar.

## C-17 · Gestoría no ve Facturas en su menú

- **Quién:** gestoría.
- **Antes:** tiene permiso para Facturas y para el export, pero cuelgan de «Gastos & Facturas», cuyo enlace es Gastos, que
  no puede abrir. Al ocultarse el grupo, se ocultan las dos.
- **Después:** ve el grupo «Facturas y gestoría» con esas dos pantallas. Gastos sigue sin salirle.
- **Resto de roles:** su menú no cambia.
- **Imagen:** ![Antes y después de C-17](img/c-17.png)
- **Decisión:** aprobada el 2026-12-24. Construida, sin publicar.

## C-18 · De la llamada a la venta sin volver a buscar

- **Quién:** closer y dirección; también setter si marca la llamada y puede registrar ventas.
- **Antes:** marcar «Venta» solo cambia el resultado. La venta se registra aparte, buscando otra vez a la persona, y hay
  llamadas marcadas como venta sin venta registrada.
- **Después:** al marcar «Venta» se abre el alta en el paso 2, con la persona y la llamada vinculadas. Si se deja a
  medias, la llamada enseña «Falta registrar la venta» y el botón.
- **Si ya hay venta de esa llamada:** no se abre otra alta, para no duplicarla. Cuenta también una de la misma persona sin
  llamada vinculada, hecha desde ese día, y las de otros closers.
- **Dinero:** no cambia ninguna regla de `docs/MONEY.md`. Marcar «Venta» sigue sin crear la venta ni la comisión.
- **Imagen:** ![Antes y después de C-18](img/c-18.png)
- **Decisión:** aprobada el 2026-12-24. Construida, sin publicar.

## C-19 · Tarjeta de la agenda: tres pestañas en vez de todo seguido

- **Quién:** closer, setter, cold caller y dirección.
- **Antes:** una sola columna muy larga. El estado sale dos veces, el contacto tres, y los enlaces y datos de campaña se
  mezclan con identificadores técnicos. Borrar y cancelar están junto a las acciones diarias.
- **Después:** arriba, fecha, closer, estado y las acciones del momento. Debajo, «Preparar» (contacto, respuestas, llamadas
  anteriores), «Resultado» (marcado, venta, notas, grabación) y «Datos» (equipo, origen; lo técnico plegado).
- **Pestaña inicial:** «Preparar» hasta la hora de la llamada, «Resultado» después.
- **No se pierde nada:** lo poco frecuente pasa al menú de tres puntos. Permisos y nombres de estados no cambian.
- **Único añadido:** «Llamar», que abre el teléfono que ya se muestra.
- **Imágenes:** [antes](img/c-19-antes.png), [después](img/c-19.png), [móvil y menú](img/c-19-movil.png)
- **Decisión:** aprobada por el dueño el 2026-12-24 y construida.
- **Corrección del dueño, el mismo día:** fuera el briefing. El closer sabe qué mirar y sigue su guion: «Preparar» enseña teléfono,
  email e Instagram si los hay, y todas las respuestas de la reserva. La puntuación del lead pasa, plegada, a «Datos». En «Resultado»,
  los seis botones son ahora un desplegable que guarda al elegir, con «Reagendar», que abre el reprogramador de siempre.
- **Comprobado:** 16 usos de la tarjeta real en navegador con datos simulados: pestañas, menú, permisos, notas y móvil.

## C-20 · Tras crear una campaña, verla

- **Quién:** media buyer, marketing y dirección.
- **Antes:** la pantalla abre en atribución. Al crear una campaña seguías ahí y no veías la que acababas de crear.
- **Después:** al crearla, pasa a la pestaña «Campañas», donde está la lista.
- **Decisión:** aprobada por el dueño el 2026-12-24 y construida.
- **Corrección tras la prueba en navegador:** la pestaña cambiaba después de pasar por el servidor, así que recargar justo
  al ver «Campaña creada» devolvía a la inicial. Ahora la dirección cambia en el acto (`lib/filters/use-url-filters.ts`).
  Reproducido antes y comprobado después con Next real en local.
