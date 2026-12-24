# SOPs contra pantallas

Fecha: 2026-12-24 · INSPECTED: comprobado en el código, no usando la app. Fuentes de cada rol: [roles.md](roles.md).

**Cubierto** exige pasar la prueba de sentido (diseño, 13.2). **A medias:** existe, pero falla la pregunta indicada.

| Módulo    | Paso del SOP                             | Rol            | Pantalla                   | Estado   | Qué falla                                                         |
| --------- | ---------------------------------------- | -------------- | -------------------------- | -------- | ----------------------------------------------------------------- |
| Ventas    | Registrar la venta tras cerrar           | Closer         | Registro → Nueva venta     | Cubierto | Desde C-18 se abre desde la llamada y queda enlazada              |
| Ventas    | Contrato y firma                         | Closer         | Alta de venta              | Cubierto |                                                                   |
| Ventas    | Reserva que no cuenta como venta         | Closer         | Reservas                   | Cubierto |                                                                   |
| Cobros    | Aviso según el día del impago            | Cobros         | Morosidad                  | A medias | 1: no dice qué toca hoy                                           |
| Cobros    | Registrar cada intento, con canal y hora | Cobros         | Pagos                      | A medias | 3: solo nota, y fuera de su menú                                  |
| Cobros    | Pasar a recobro                          | Cobros         | Recobro                    | Cubierto |                                                                   |
| CRM       | Lead nuevo en 5 minutos o menos          | Setter         | Conversaciones / Contactos | A medias | 1: mide el tiempo, no ordena la cola                              |
| CRM       | Confirmar citas                          | Setter         | Agendas                    | A medias | 3: sin lista de «sin confirmar» comprobada                        |
| CRM       | 7 intentos por lead                      | Setter         | —                          | No       | No se han encontrado contados fuera de cold calling               |
| CRM       | Cuatro datos para el closer              | Setter         | Ficha de la cita           | A medias | 4: depende del formulario. Desde C-19 se ven todas las respuestas |
| CRM       | Resultado de la llamada                  | Closer         | Ficha de la cita           | A medias | 5: seis resultados frente a once del SOP                          |
| CRM       | Seguimiento con fecha                    | Closer         | Pipeline                   | A medias | 3: guarda etapa, no fecha                                         |
| Llamadas  | Bloque de llamadas                       | Cold caller    | Llamadas                   | Cubierto |                                                                   |
| Campañas  | Escalar, esperar o apagar                | Media buyer    | Campañas y Atribución      | A medias | 2: hay que cruzar dos pantallas                                   |
| Alumnos   | Detectar riesgo y reactivar              | CSM            | Atención                   | Cubierto |                                                                   |
| Alumnos   | Soporte en menos de 2 h                  | CSM            | —                          | No       | Sin medida encontrada                                             |
| Equipo    | Aprender el proceso del rol              | Todos          | Formación                  | A medias | 1: sin contenido salvo colaboradoras                              |
| Equipo    | Comisión clara                           | Closer, setter | Comisiones                 | Cubierto |                                                                   |
| Finanzas  | Reunir facturas                          | Gestoría       | Facturas y Gestoría        | Cubierto | En su menú desde C-17                                             |
| Contenido | Referencia → versión → edición           | Contenido      | 12 entradas                | A medias | 4: el hilo se corta (diseño, 7.1)                                 |

| Lanzamientos | Plan de tareas con responsable y fecha | Marketing | Contenido del lanzamiento | A medias | 2: hay lista y calendario; no se ha encontrado responsable |
| Lanzamientos | Previsión en tres escenarios | CEO, growth | — | No | No encontrada |
| Lanzamientos | Registro y coste por registro | Media buyer | Lanzamiento e Informe | Cubierto | |
| Lanzamientos | Asistencia al webinar y retención hasta la oferta | Growth | Informe | No | Su embudo pasa de «confirmaron» a «agendaron»: faltan los dos pasos donde más se pierde |
| Lanzamientos | De agenda a llamada y venta | Closer, growth | Informe | Cubierto | |
| Lanzamientos | Seguimiento distinto a quien no vino, vio parte o no compró | Marketing | Contenido del lanzamiento | A medias | 4: sin dato de asistencia no se puede separar |
| Lanzamientos | Comparar con la previsión y el anterior; decidir | CEO | Informe | A medias | 1: da frenos y acciones; no se ha encontrado la comparación |
| Evergreen | Anuncio → vídeo → formulario → calendario | Growth, media buyer | Embudos | A medias | 2: visitas y opt-ins sí; el vídeo se mira en otra pantalla |
| Colaboraciones | Su enlace propio, para atribuirle la persona | Colaboradora | Comisiones | A medias | 3: el enlace está en la vista de administración; no se ha encontrado en la suya |
| Colaboraciones | Ver a quién trajo y qué cobra | Colaboradora | Embudo y Mis comisiones | Cubierto | |
| Colaboraciones | Guion con un ángulo y una palabra clave | Colaboradora | Formación | A medias | 3: se aprende allí, no está donde crea la pieza |
| Integraciones | Conectar una herramienta sin ayuda | Admin | Integraciones | Sin evidencia | Sin SOP propio. La app sí obliga a decir dónde se crea, dónde va el secreto y cómo se prueba |

**Contradicción entre documentos:** el manual de colaboradoras pide hasta 5 intentos por lead. El dueño decidió 7. Manda
el dueño; falta corregir el manual.
