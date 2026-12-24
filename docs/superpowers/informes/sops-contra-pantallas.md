# SOPs contra pantallas

Fecha: 2026-12-24 · INSPECTED: comprobado en el código, no usando la app. Fuentes de cada rol: [roles.md](roles.md).

**Cubierto** exige pasar la prueba de sentido (diseño, 13.2). **A medias:** existe, pero falla la pregunta indicada.

| Módulo | Paso del SOP | Rol | Pantalla | Estado | Qué falla |
|---|---|---|---|---|---|
| Ventas | Registrar la venta tras cerrar | Closer | Registro → Nueva venta | A medias | 4: no enlaza con la llamada |
| Ventas | Contrato y firma | Closer | Alta de venta | Cubierto | |
| Ventas | Reserva que no cuenta como venta | Closer | Reservas | Cubierto | |
| Cobros | Aviso según el día del impago | Cobros | Morosidad | A medias | 1: no dice qué toca hoy |
| Cobros | Registrar cada intento, con canal y hora | Cobros | Pagos | A medias | 3: solo nota, y fuera de su menú |
| Cobros | Pasar a recobro | Cobros | Recobro | Cubierto | |
| CRM | Lead nuevo en 5 minutos o menos | Setter | Conversaciones / Contactos | A medias | 1: mide el tiempo, no ordena la cola |
| CRM | Confirmar citas | Setter | Agendas | A medias | 3: sin lista de «sin confirmar» comprobada |
| CRM | 7 intentos por lead | Setter | — | No | No se han encontrado contados fuera de cold calling |
| CRM | Cuatro datos para el closer | Setter | Ficha de la cita | A medias | 4: depende del formulario |
| CRM | Resultado de la llamada | Closer | Ficha de la cita | A medias | 5: seis resultados frente a once del SOP |
| CRM | Seguimiento con fecha | Closer | Pipeline | A medias | 3: guarda etapa, no fecha |
| Llamadas | Bloque de llamadas | Cold caller | Llamadas | Cubierto | |
| Campañas | Escalar, esperar o apagar | Media buyer | Campañas y Atribución | A medias | 2: hay que cruzar dos pantallas |
| Alumnos | Detectar riesgo y reactivar | CSM | Atención | Cubierto | |
| Alumnos | Soporte en menos de 2 h | CSM | — | No | Sin medida encontrada |
| Equipo | Aprender el proceso del rol | Todos | Formación | A medias | 1: sin contenido salvo colaboradoras |
| Equipo | Comisión clara | Closer, setter | Comisiones | Cubierto | |
| Finanzas | Reunir facturas | Gestoría | Facturas y Gestoría | A medias | 3: no salen en su menú |
| Contenido | Referencia → versión → edición | Contenido | 12 entradas | A medias | 4: el hilo se corta (diseño, 7.1) |

Sin evaluar todavía: evergreen, lanzamientos, colaboraciones e integraciones. Se hará al empezar su módulo, con su SOP.
