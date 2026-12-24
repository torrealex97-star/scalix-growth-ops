# Bloque 2 — Fichas de cambio: menú, inicio y avisos

Preparado el 2026-12-24.

**Decisión del dueño (2026-12-24):** el menú (I-01) y el inicio (I-03) se quedan con el diseño actual; la propuesta era
plana y perdía mucho visualmente. Se construyen I-02, I-04 y la corrección de los rótulos de agendas.

**Regla para todo el plan:** ordenar sin aplanar. Una propuesta conserva iconos, color, gráficas y jerarquía de la pantalla
actual, y se enseña sobre una captura real, no sobre un esquema.
Diseño: sección 6. INSPECTED en el código y
con la app abierta en local. Las cifras de la imagen son inventadas.

![Antes y después](img/i-00.png)

## I-01 · Rechazada · Un nombre por pantalla y menos entradas

- **Antes:** «Métricas» y dos «Métricas y KPIs» llevan a tres sitios distintos; hay dos «Campañas» y dos «Cobros». Alumnos
  tiene 11 entradas y Configuración, 11.
- **Después:** seis entradas como mucho por departamento. Lo demás pasa a pestañas de la misma pantalla.

| Hoy                             | Después                                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Dashboard                       | Inicio                                                                                                             |
| Métricas                        | Visión del negocio                                                                                                 |
| Ventas → Métricas y KPIs        | Rendimiento del equipo                                                                                             |
| Ventas → Ventas & Cobros        | Ventas y pagos (dentro, «Pagos de clientes»)                                                                       |
| Marketing → Métricas y KPIs     | Anuncios y atribución                                                                                              |
| Colaboradoras → Campañas        | Campañas de colaboradoras                                                                                          |
| Finanzas → Cobros               | Conciliación (dentro, «Cobros recibidos»)                                                                          |
| Alumnos, 11 entradas            | Alumnos (con cancelaciones y contratos), Formaciones, Atención, Calidad (con feedback y reseñas), Puntos, Cohortes |
| Contratos de equipo, en Alumnos | Configuración → Equipo                                                                                             |
| Configuración, 11 entradas      | General, Equipo, Comisiones, Integraciones, Formularios y contratos, Registro                                      |

- **No cambia:** ninguna dirección ni permiso. Los enlaces guardados siguen valiendo. Contenido (12 entradas) va en el
  bloque 3, con su flujo.

## I-02 · El submenú no se cierra solo

- **Antes:** al entrar en Pipeline o Reservas, el grupo se cierra y se pierde el sitio. Solo gestoría lo tiene arreglado.
- **Después:** el grupo de la pantalla en la que estás queda abierto, para todos los roles.

## I-03 · Rechazada · Inicio: cómo va, dónde se frena y qué hacer hoy

![Inicio actual](img/i-03-antes.png)

- **Antes:** un embudo enorme y hasta 14 bloques seguidos. Para saber qué hacer hay que interpretarlos.
- **Después:** tres zonas, en este orden, y nada más a la vista. El detalle que hoy ocupa la pantalla queda debajo, en
  «Ver detalle». No se borra.

| Quién            | Cómo va                                        | Dónde se frena                             | Qué hacer hoy                                       |
| ---------------- | ---------------------------------------------- | ------------------------------------------ | --------------------------------------------------- |
| CEO, growth      | Cobrado, ventas, CAC de medios, asistencia     | El eslabón más débil y el periodo de antes | Citas sin marcar, cuotas vencidas, integraciones    |
| Manager          | Asistencia y cierre del equipo                 | Quién se aleja más del objetivo            | Citas sin marcar y seguimientos vencidos            |
| Closer           | Sus llamadas, cierre sobre asistidas, comisión | —                                          | Llamadas de hoy, seguimientos y llamadas sin enlace |
| Setter y triager | Sus agendas y su asistencia                    | —                                          | Citas de hoy y seguimientos                         |
| Colaboradora     | Sus agendas, ventas y comisión                 | —                                          | Lo mismo que hoy                                    |

- **Reglas:** el freno sale del diagnóstico que ya existe (`lib/metrics/cuello-botella.ts`); sin datos suficientes dice qué
  falta. Cada tarea lleva a la lista ya filtrada. Quien no puede ver una cifra no la recibe del servidor.
- **Quien no tiene Inicio** (marketing, editor, CSM, cobros, gestoría, cold caller) sigue entrando en su pantalla actual.

- **Fallo encontrado al preparar esto:** el inicio enseña hoy tres totales de agendas distintos y rotula «Sin canceladas»
  una cifra que las incluye. Se corrigen solo los rótulos: uno cuenta citas del periodo, con canceladas, y el otro
  reservas hechas en el periodo.
- **Repetidos que se van:** facturación, cobrado y ventas salen dos veces en la misma pantalla.

## I-04 · Avisos agrupados

![Construido](img/i-04-construido.png)

- **Antes:** «9+» y una lista larga: cada cita sin marcar, cada llamada sin enlace, cobros y alertas, todo seguido.
- **Después:** el número cuenta asuntos, no filas. Un renglón por asunto con su botón. Se despliega para marcar uno a uno,
  como hoy.

## Repaso por rol

| Rol                     | Qué gana                                                   | Qué hay que vigilar                        |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------ |
| CEO y growth            | La respuesta antes que las gráficas                        | Que el detalle siga a un clic              |
| Manager                 | Sabe a quién ayudar hoy                                    | No señalar a alguien con pocas citas       |
| Closer y setter         | Abre y ve su día                                           | Que «sin marcar» no parezca una regañina   |
| Marketing y media buyer | «Anuncios y atribución» en vez de otro «Métricas»          | Su entrada directa no cambia               |
| CSM                     | De 11 entradas a 6                                         | Cancelaciones a un clic, dentro de Alumnos |
| Cobros y gestoría       | «Pagos de clientes» y «Conciliación» ya no se llaman igual | Sus accesos, idénticos                     |
| Colaboradora            | Sus campañas dejan de confundirse con los anuncios         | No ve ninguna entrada nueva                |

## Hecho cuando

Un test recorre el menú de cada rol: mismas pantallas permitidas que hoy, ningún nombre repetido y seis entradas como
mucho por departamento. Cada tarea del inicio abre su lista filtrada, con el mismo número.
