# Bloque 1 — Fichas de cambio: métricas y sistema visual

Preparado y **aprobado entero el 2026-12-24**. Publicarlo en producción necesita su propio sí. Las cifras de las imágenes
son inventadas.

| Ficha                         | Estado                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------ |
| M-02, M-03, M-04              | Construidas y TESTED con el test de cuadre (`tests/metrics/cuadre-tasas.test.mjs`). Sin publicar |
| M-05                          | Construida y TESTED. Sin publicar                                                                |
| M-01, M-06 (una sola tarjeta) | Construidas. Revisadas con la app abierta en claro, oscuro y móvil. Sin publicar                 |
| M-07                          | Construida en local. Cuadra con Unit Economics (`tests/metrics/resultado-agendas.test.mjs`)      |
| M-08                          | Construida y TESTED (`tests/perfiles-agendas.test.mjs`). Sin publicar                            |

**Encontrado al construir:** la pestaña Métricas de Agendas filtraba las ventas por fecha sin pedir la fecha a la base de
datos. Con cualquier periodo elegido, los cierres de cada closer salían a cero. Corregido. Además contaba como cierre las
reservas sin completar, contra `docs/MONEY.md` D8.

## M-01 · Sistema visual base

![Antes y después](img/m-01.png)

|                 | Antes                                      | Después                                                            |
| --------------- | ------------------------------------------ | ------------------------------------------------------------------ |
| Letra           | Inter y Space Grotesk                      | Geist                                                              |
| Tarjetas        | Fondo gris, sombra y esquinas muy redondas | Fondo liso, borde fino, esquinas de 8 px                           |
| Botón principal | Color de marca                             | Negro o blanco, según el tema                                      |
| Color de marca  | En botones y adornos                       | Solo en enlaces, foco y selección. Cada subcuenta conserva el suyo |
| Estado          | Un punto de color, sin texto               | Texto y color                                                      |

- **Para quién:** todos. Se decide una vez y las demás pantallas lo siguen.
- **Riesgo:** cambia el aspecto de toda la app a la vez. Se entrega con capturas de cada tipo de pantalla.

## M-02 · Una sola asistencia

![Antes y después](img/m-02-m-03.png)

- **Antes:** Agendas, Mi día y Campañas dividen entre las citas marcadas. Embudo comercial divide entre todas, incluidas
  canceladas y futuras. La misma persona sale con dos cifras. El objetivo es 65–70 % y **pasarse sale en rojo**; otras
  pantallas usan 60 o 70.
- **Después:** asistidas / (asistidas + no presentadas), en toda la app. Objetivo mínimo: 50 % en B2C y 70 % en B2B.
  Al lado, las citas sin marcar, con enlace para marcarlas.
- **Para quién:** el setter y el manager discuten el proceso, no el número.

## M-03 · Cierre: tres tasas, en este orden

- **Antes:** «cierre» significa cosas distintas según la pantalla. En Agendas se colorea con el listón de la asistencia:
  un 25 % sale en rojo. El panel de growth solo cuenta ventas con cita enlazada; Agendas, todas las del closer.
- **Después:** primero **sobre asistidas**; después **sobre agendas totales**; por último **sobre ofertas**, solo si se ha
  marcado la oferta en al menos el 80 % de las asistidas. Si no, «—» con el motivo.
- **Agendas totales:** todas las del periodo cuya hora ya pasó, canceladas incluidas. Sin reprogramadas, que ya cuentan
  en su nueva fecha.
- **Ventas:** las activas que tienen closer. Se avisa de cuántas no tienen la cita enlazada; desde C-18 se enlazan solas.
- Sin objetivo declarado no hay color.

## M-04 · Tipo de negocio

- **Antes:** ya existe en Ajustes, pero es texto libre y ninguna métrica lo usa.
- **Después:** un selector, B2C o B2B, que fija el objetivo de asistencia. Sin cambio de esquema. Si un texto antiguo no
  permite saberlo, se pide elegir y la asistencia no lleva objetivo hasta entonces.

## M-05 · Nombres que no engañan

| Hoy                                    | Después                       | Por qué                                 |
| -------------------------------------- | ----------------------------- | --------------------------------------- |
| LTV (facturación por cliente)          | Facturación por cliente       | No descuenta costes ni es de por vida   |
| LTV:CAC                                | Se retira                     | Sale mejor de lo real                   |
| CAC                                    | CAC de medios                 | Solo incluye anuncios                   |
| ROAS con facturación en algunas tablas | ROAS con lo cobrado, en todas | Una venta a plazos no es dinero cobrado |

**Efecto:** el ROAS bajará donde se usaba facturación. Se avisa en pantalla de que ha cambiado la definición.

**Al construir:** el resumen de Atribución solo sumaba el gasto de las campañas con agendas; ahora suma todo. «ROAS según
Meta» se llama así porque es lo que declara Meta, no lo cobrado. El aviso de «CAC» medía coste por venta y ya lo dice.

## M-06 · Una tarjeta y un test de cuadre

- **Antes:** varias tarjetas de métrica distintas y pantallas que calculan por su cuenta.
- **Después:** una tarjeta. Un test con datos fijos falla si dos pantallas dan cifras distintas para lo mismo.

## M-07 · Asistencia, no-show y cancelación por fuente

![Propuesta](img/m-07.png)

- **Pedida por el dueño** el 2026-12-24: cantidad y % de asistencia, cancelación y no-show, filtrables por fuente.
- **Antes:** Agendas → Métricas no enseña canceladas, solo filtra por periodo y solo agrupa por persona. Unit Economics
  da los tres porcentajes sobre todas las agendas, con otra base.
- **Después:** cuatro cifras arriba y un desglose por fuente, campaña, setter, closer o colaboradora, con los mismos
  filtros. Unit Economics usa la misma cuenta.
- **Cuenta:** asistencia y no-show sobre citas con resultado (suman 100 %); cancelación sobre todas las agendas. La
  reprogramada cuenta una vez, en su nueva fecha.
- **Permisos:** cada rol sigue viendo las citas que ya ve. Colaboradora, solo dirección y manager.

## M-08 · Quién asiste y quién compra

- **Pedida por el dueño** el 2026-12-24: tarjetas que digan qué tienen en común quienes asisten y quienes compran, con el
  formulario y las llamadas. Aprobada para construir ese día.
- **Antes:** hay porcentajes por fuente y persona, pero nada dice qué perfil hay detrás.
- **Después:** en Agendas → Métricas, con los mismos filtros, el mejor perfil en una línea y cuatro tarjetas pequeñas:
  «Compran», «Asisten y no compran», «Asisten» y «No asisten nunca». Una línea por rasgo, con su % y el del resto; al
  pulsarla salen la pregunta, la frase y cuántas personas son. Entran también fuente, campaña, mes, día, hora y
  antelación de la reserva.
- **Desglose de arriba:** gana la columna «Compraron» y se puede agrupar por mes, día de la semana y hora.
- **Cuenta:** personas, no citas. Asistencia sobre citas con resultado; compra sobre quienes asistieron (`docs/MONEY.md`
  D8). Cada respuesta se compara solo con otras respuestas a la misma pregunta.
- **Trampa medida:** en formularios antiguos solo hay respuestas de quien asistió (100 %). Una pregunta sin no-shows no
  sirve para medir asistencia y se descarta.
- **Umbral:** 20 personas o más y diferencia clara con el resto; con pocos datos se escribe «Pista». Nunca una causa.
- **Nada inventado (regla del dueño):** no interviene ninguna IA. Se cuenta lo que la persona contestó en el formulario,
  escribió en el chat antes de la cita y dijo en la llamada; nunca lo que dijo el closer ni un resumen. Cada línea dicha
  lleva su frase literal (solo admin y dirección). Si no se distingue quién habla, la llamada no cuenta.
- **Casualidad fuera:** prueba exacta de Fisher. Menos de 1 entre 100 se enseña; menos de 5 entre 100, como «Pista»; el
  resto se calla. Con las llamadas actuales, casi ninguna frase suelta separa a quien compra: la tarjeta lo dice.
- **Llamadas:** explican la compra, nunca la asistencia (solo existen si la persona asistió). Se leen una vez, 40 por
  visita, y se guardan solo las frases en `appointments.ai_analysis.dichos_lead`. El borrado por privacidad las elimina.
- **Chats:** hoy ningún chat pertenece a un contacto con cita, así que aportan 0. Contarán solos cuando coincidan.
- **Para quién:** media buyer y marketing (a quién dirigir anuncios y mensajes), setter (a quién confirmar más), closer
  (qué preparar), dirección. Closer y setter ven el patrón de sus citas; colaboradora no lo ve.

### D-01 · Dashboards y gráficas con vida, un solo lenguaje visual

![Antes](img/d-01-antes.png) ![Después](img/d-01-despues.png) ![Todas las gráficas](img/d-01-graficas.png)

- **Antes:** tarjetas del mismo negro que el fondo, líneas blancas (pintaban con el neutro en vez del acento), una
  leyenda de Finanzas que decía verde y pintaba azul, y cuatro gráficas con dos escalas a la vez.
- **Después:** «Resumen del negocio» con dinero, embudo, asistencia, tráfico y formularios dibujados. Todas las gráficas
  usan las piezas de `components/os/grafica.tsx`: el color sigue al concepto (facturado, acento de la subcuenta; cobrado,
  verde; coste, ámbar). Un volumen y su coste van en dos paneles con el mismo eje de tiempo.
- **Aspecto:** negro neutro sin tinte, tarjetas de cristal, menús y globos translúcidos con desenfoque. Quien pide menos
  transparencia en su sistema los ve opacos.
- **Fallo corregido:** fuera de la hora peninsular la serie diaria empezaba el último día del mes anterior. Lo mismo
  pasaba con el mes de las tarjetas del dashboard, el gasto de Campañas y el rango de Visión del negocio: ahora todos
  leen el periodo en la zona del negocio (`tests/periodo-zona-negocio.test.mjs`).
- **Instagram:** alcance y visitas al perfil van en gráficas separadas (juntas, las visitas parecían cero) y el
  crecimiento de seguidores se ajusta a sus datos y lo dice en el título.
- **Formularios:** el tiempo por pregunta se lee en segundos, no en milisegundos.
- **Por rol:** dirección lo lee de un vistazo; closer, setter y manager conservan su resumen; media buyer compara coste
  por campaña sin una línea que finja evolución; finanzas distingue cobrado de facturado siempre por el mismo color.

## Repaso por rol

| Rol                                  | Qué cambia para esa persona                                      |
| ------------------------------------ | ---------------------------------------------------------------- |
| CEO y growth                         | Un solo número por métrica; ROAS y CAC, más duros y reales       |
| Manager                              | Compara personas sin cifras contradictorias                      |
| Setter                               | Su asistencia se mide contra el objetivo de su tipo de negocio   |
| Closer                               | Su cierre deja de salir en rojo por un listón que no era el suyo |
| Media buyer y marketing              | ROAS con lo cobrado: algunas campañas bajarán                    |
| Finanzas y gestoría                  | Lo cobrado y lo contratado dejan de mezclarse                    |
| Contenido, editor, colaboradora, CSM | Solo el aspecto (M-01)                                           |

## Orden de construcción

M-04, M-02 y M-03 juntas, con su test de cuadre; después M-05; y M-01 con M-06 para no rehacer cada tarjeta dos veces.
