# Paneles por puesto — Plan

**Objetivo:** cada puesto abre la app y ve lo suyo, sin nada que le confunda. A una persona concreta se le pueden sumar
pantallas sin perder su panel.

**Estado:** propuesto, sin construir. Las cifras de producción se dan al dueño en el chat: este repo es público.

## 1. Qué falla hoy

Leído en el código y comprobado en producción, solo lectura.

| Fallo                                                                                                  | Consecuencia                                                               |
| ------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Las pantallas de una persona se guardan como **lista fija** (`users.page_overrides`)                   | Mejorar su puesto no le llega: sigue con la lista del día en que se guardó |
| Con lista propia, el menú se salta los roles (`makeNavFilter`)                                         | Setter y colaboradoras ven «Llamadas sin atribuir», que es de dirección    |
| Las pestañas de CRM, Ventas y Analítica no miran el puesto                                             | Aparecen pestañas que no están en su menú                                  |
| La búsqueda de colaboradores exige rol en la pantalla y en su API                                      | Marcarla en Usuarios no sirve: la persona entra y se la rechaza            |
| El inicio enseña a la setter origen, campañas y anuncios                                               | Datos que no son suyos ni puede cambiar                                    |
| La setter lee conversaciones, pero solo los contactos **que ya tienen cita** (`contacts_select_scope`) | Quien solo ha escrito por Instagram le sale «Sin nombre»                   |
| El usuario de Instagram no se guarda al importar de GHL                                                | Nadie lo ve, tampoco dirección                                             |
| Las conversaciones llegan sin persona asignada                                                         | No se puede decir cuáles son de cada setter                                |
| El contacto del mensaje y el de la agenda no quedan unidos                                             | No se ve qué conversación acabó en agenda                                  |

## 2. Cómo funcionará

**Panel del puesto + añadidos − ocultos.** El panel vive en el código, en un solo sitio, y se actualiza para todos. De cada
persona solo se guarda la diferencia.

- En Usuarios: «Panel: Setter», debajo «Añadido a esta persona» y «Oculto a esta persona», y «Volver al panel del puesto».
- Menú, pestañas, buscador, barra del móvil, pantalla y API leen la misma regla.
- Añadir una pantalla da entrada a la pantalla y a su API. **No amplía los datos:** la base de datos sigue mandando.
- Las listas ya guardadas se traducen al leerlas, sin tocar la base de datos: lo que se añadió o quitó a propósito se respeta.
- Manager de closing y manager de setting son dos paneles del rol Manager, no roles nuevos. Ocultan pantallas; sus permisos
  sobre los datos siguen siendo los de manager. Separarlos también en datos exige una migración aparte.

## 3. Qué ve cada puesto

Formación la ven todos. «Se quita» es del panel: se puede devolver a una persona.

| Puesto                          | Su pregunta                                                  | Panel                                                                                                                                  | Se quita                                                                                 | Le falta hoy                                            |
| ------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| **Setter**                      | ¿A quién escribo ahora y qué pasó con quien agendé?          | Inicio, Conversaciones, Agendas, Pipeline, Contactos, Mis ventas, Mis comisiones, KPI diario, Tareas, Enlaces, Biblioteca, Testimonios | Sin atribuir, Embudo, Ranking, Actividad del equipo, Cobros, Reservas, origen y anuncios | Inicio propio, nombres en mensajes, notas del closer    |
| **Setter telefónico** (triager) | ¿A quién llamo ahora?                                        | Agendas, Contactos, KPI diario, Tareas, Testimonios                                                                                    | Sin atribuir, Embudo, Ranking                                                            | Inicio y comisiones: por decidir                        |
| **Cold caller**                 | ¿Cuál es la siguiente llamada?                               | Llamadas, Agendas, Contactos, Pipeline, Mis comisiones, KPI diario, Tareas, Enlaces, Biblioteca, Testimonios                           | Sin atribuir, Embudo, Ranking                                                            | —                                                       |
| **Closer**                      | ¿Con quién hablo y qué dinero está a medias?                 | Inicio, Agendas, Pipeline, Contactos, Ventas, Cobros, Reservas, Mis comisiones, mis métricas, KPI diario, Tareas y Recursos de venta   | Sin atribuir, Actividad de prospección, origen y anuncios                                | Seguimientos y pagos fallidos en el inicio              |
| **Manager de closing**          | ¿A qué closer ayudo hoy y con qué?                           | CRM completo, Embudo, Ranking, Ventas y cobros, Comisiones, Grabaciones, Contratos, Tareas                                             | Marketing, Clientes, Finanzas                                                            | Panel propio                                            |
| **Manager de setting**          | ¿Qué setter se queda atrás: respuesta, enlaces o asistencia? | Conversaciones, CRM completo, Embudo, Ranking, Actividad y KPI, Comisiones, Tareas                                                     | Contratos, Clientes, Finanzas                                                            | Panel propio                                            |
| **Manager de cold calling**     | ¿Quién se queda atrás y por qué?                             | El actual                                                                                                                              | Sin atribuir                                                                             | —                                                       |
| **Colaboradora**                | ¿Está todo lo mío a mi nombre?                               | Inicio, su ficha, Enlaces, Contactos, Agendas, Ventas, Cobros, Reservas, Tareas; Testimonios, por decidir                              | Sin atribuir, Embudo, Ranking, Actividad, Comisiones del equipo                          | A algunas les faltan Enlaces, Tareas o su ficha         |
| **Marketing**                   | ¿Qué trae llamadas cualificadas y caja?                      | El actual, con Búsqueda de colaboradores                                                                                               | —                                                                                        | Búsqueda: hoy está en el menú pero su puesto no la abre |
| **Editor**                      | ¿Qué pieza empiezo?                                          | El actual                                                                                                                              | —                                                                                        | —                                                       |
| **Customer success**            | ¿Quién espera respuesta?                                     | El actual                                                                                                                              | —                                                                                        | —                                                       |
| **Cobros**                      | ¿Qué toca hoy con cada impago?                               | El actual                                                                                                                              | —                                                                                        | —                                                       |
| **Gestoría**                    | ¿Tengo todas las facturas?                                   | El actual                                                                                                                              | —                                                                                        | —                                                       |
| **Dirección y administración**  | ¿Qué exige mi decisión?                                      | Todo                                                                                                                                   | —                                                                                        | —                                                       |
| **Adscripción**                 | Sin evidencia                                                | El actual                                                                                                                              | —                                                                                        | Saber quién lo usa                                      |

Base: `docs/superpowers/informes/roles.md` y las peticiones del dueño. Los paneles de los dos managers son propuesta: solo
hay SOP del manager comercial.

## 4. Fases

Una fase, una rama, un PR. Cada una lleva imagen de antes y después aprobada antes de construir, a 1.440 y 390 px.

### Fase 1 · La setter (lo urgente)

- [ ] **Panel + añadidos** en `lib/auth/permissions.ts`, con las listas antiguas traducidas al leerlas. Se estrena con setter.
- [ ] **Pestañas** de CRM, Ventas y Analítica con la misma regla que el menú, para todos.
- [ ] **Búsqueda de colaboradores** como añadido: la pantalla y su API comprueban el acceso con `requirePantalla`. Las
      cuentas de pago de la búsqueda siguen siendo de administración.
- [ ] **Nombres en Conversaciones:** el servidor entrega el nombre de los contactos de las conversaciones que ya puede leer,
      de su subcuenta y nada más. Sin abrirle el resto de contactos.
- [ ] **Usuario de Instagram:** comprobar qué campo lo trae en GHL, guardarlo y rellenar lo ya importado. Si GHL no lo
      entrega, se dice en la pantalla.
- [ ] **Inicio de setter**, un solo filtro de periodo arriba:
  1. Cifras: conversaciones, enlaces enviados, agendas, asistencias, no se presentó, canceladas, cierres, Cash Collected y
     su comisión (pagada, por pagar, por aprobar).
  2. Conversaciones y aperturas por canal: Instagram, TikTok y otros.
  3. **Todas sus agendas:** persona, fecha, closer, resultado, nota del closer, cierre y cobrado. Filtro por estado; la fila
     abre la ficha.
  4. Por marcar y hoy, como ahora.
- [x] **Mis ventas:** persona, producto, fecha, closer, importe, cobrado y mi comisión. Sin filtros de equipo ni desglose
      por origen.
- [x] **Mis comisiones:** solo lo suyo, sin filtro por tipo ni enlaces repetidos.

**Hecho cuando:** una setter con lista antigua ve el panel nuevo; sus cifras cuadran con Agendas, Ventas y Comisiones; no
llega ninguna fila de otra persona ni de otra subcuenta.

### Fase 2 · De quién es cada conversación

- [ ] Guardar quién lleva cada conversación. Si GHL no lo manda, se asigna en la bandeja.
- [ ] Unir el contacto del mensaje con el de la agenda solo por dato exacto (id de GHL, correo o teléfono). Nunca por nombre.
- [ ] Hasta entonces el inicio dice «Conversaciones de la cuenta», no «mis conversaciones».

### Fase 3 · Resto de puestos y pantalla de Usuarios

- [ ] Paneles de closer, setter telefónico, cold caller, colaboradora y los dos managers.
- [ ] Usuarios: panel, añadidos, ocultos y volver al panel.
- [ ] Inicio de closer y colaboradora sin origen ni anuncios que no son suyos.

### Fase 4 · Repaso con la app abierta

- [ ] Recorrer la app con cada puesto, en ordenador y móvil, con datos inventados, y marcar lo que sobra o falta.
- [ ] Pasar lo aprendido a `docs/DISENO.md`, `docs/METRICS.md` y `roles.md`.

## 5. Pruebas

- Por puesto: menú, pestañas, buscador, barra móvil y API dan la misma lista.
- Lista antigua idéntica al puesto → sigue al puesto; con algo añadido o quitado → se conserva.
- Añadido: entra en la pantalla y en su API; sin él, 403.
- Aislamiento: una setter no recibe contactos, ventas ni comisiones de otra persona o subcuenta.
- Dinero según `docs/MONEY.md`: reservas (D8) y veto de comisiones (D9).
- `npm run quality` en verde.

## 6. Riesgos

- **Se amplía el acceso a nombres de contacto** para la setter: solo el nombre y el usuario, y solo de conversaciones que ya
  lee.
- **Personas con lista antigua cambian de menú** al publicar. Se entrega antes la lista de quién gana o pierde cada pantalla.
- **Notas del closer:** solo se verán las que el closer escriba.
- Ninguna fase necesita migración. Si apareciera una, se pide permiso antes.

## 7. Por decidir

1. Setter telefónico: ¿inicio y comisiones como la setter? Recomendado: sí, hacen el mismo trabajo.
2. Closer: ¿Embudo y Ranking del equipo, o solo sus métricas? Recomendado: solo las suyas y el Ranking.
3. Colaboradora: ¿Testimonios en su panel? Recomendado: sí, como material para publicar.
