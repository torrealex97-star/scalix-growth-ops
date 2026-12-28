# Panel de setter

Pedido: que la setter vea sus conversaciones, sus agendas y su dinero sin tener que buscarlos, y que desaparezca lo que
no es suyo.

![Antes y después](img/v-88-inicio-setter.png)

![Móvil](img/v-89-inicio-setter-movil.png)

Datos inventados.

| Qué              | Antes                                                               | Ahora                                                                         |
| ---------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Inicio           | El del equipo: campañas, anuncios, eficiencia de marketing, ranking | Hoy, Cash Collected y comisión, sus agendas, conversaciones y la lista entera |
| Agendas          | Un total                                                            | Cada persona con closer, resultado, nota del closer y lo cobrado              |
| Conversaciones   | No salían                                                           | Por canal: aperturas, contestaron, con enlace y agendaron; y cómo empezaron   |
| Menú             | Sin atribuir, embudo y ranking                                      | Fuera. Cobros y Reservas se quedan, solo con sus leads                        |
| Pestañas         | Enseñaban pantallas que el menú escondía                            | La misma regla que el menú                                                    |
| Añadir pantallas | La lista entera, congelada el día que se guardó                     | Solo la diferencia con su puesto                                              |
| Bandeja          | «Sin nombre» hasta que había cita                                   | Nombre y, si está guardado, usuario de Instagram                              |

## Qué se conserva del inicio anterior

Hoy, por marcar, próximos 7 días, embudo, % de asistencia, % de cierre, ventas, facturación, Cash Collected, Cash
Collected medio, comparación con el periodo anterior, comisión por estado, comisión futura por mes, gráfica de evolución,
frase del día y Kaizen.

Fuera, por no ser de una setter: campañas y anuncios, actividad por fuente, eficiencia de marketing, ranking y agendas de
otros, y objetivos de empresa. Del embudo se quita «Leads»: solo ve a personas que ya agendaron con ella, así que repetía
la cifra de agendas.

## Mis ventas

![Antes y después](img/v-90-mis-ventas-setter.png)

![Móvil](img/v-91-mis-ventas-setter-movil.png)

- **Nuevo:** su comisión de cada venta y la del periodo (pagada, por pagar, por aprobar y futura).
- **Se conserva:** vendido, cobrado, gráfica, plan, estado, origen de cada contacto, buscador, exportar y nueva venta.
- **Fuera:** filtro de equipo, su propio nombre repetido en cada fila y el reparto por origen.
- El filtro pasa arriba y rige toda la pantalla.

## Comisiones

![Antes y después](img/v-92-comisiones-setter.png)

![Móvil](img/v-93-comisiones-setter-movil.png)

- **Nuevo:** una lista cliente a cliente con el pago, el porcentaje, el mes en que lo cobra y el estado. Sustituye a cinco
  pestañas y dos tablas que repetían su nombre.
- **Se conserva:** lo que cobra este mes, la previsión del siguiente, mes a mes, impagos, facturas, vendido, cobrado,
  comisión, pendiente y pagada, y exportar.
- **Fuera:** filtro por tipo y enlace personal, que ya está en Recursos de venta. De dos filtros de fecha queda uno: el mes
  en que lo cobra.

Reglas de cálculo: `docs/METRICS.md` §5 quinquies.

## Fusión con «Mis agendas»

`main` recibió otro panel del setter (ficha `panel-del-setter.md`) mientras esta ficha estaba en revisión. Queda este
inicio, que es el aprobado, y se conserva de aquel:

- **Captar colaboradoras**, de serie en el puesto, sin Gestión ni Campañas. El alta sigue siendo de dirección.
- El filtro **«En seguimiento»** en la lista de agendas.

La setter no recibe el titular ni el consumo de las cuentas de Apify. Si se le quita la pantalla en Usuarios, la API
también se le cierra.

## El servidor también lo cierra

Quitar la pantalla no bastaba: algunas rutas leen con permisos de servidor y mandaban a la setter datos de toda la cuenta.

| Dato                                                      | Antes                      | Ahora                |
| --------------------------------------------------------- | -------------------------- | -------------------- |
| Cobros por persona                                        | La cartera entera          | Solo sus leads       |
| Pagos por registrar (bandeja y campana)                   | Los de toda la cuenta      | No los recibe        |
| Notas de cobro, documentos y contratos de una venta       | Cualquiera, con su enlace  | Solo de sus ventas   |
| Llamadas sin atribuir, lanzamientos y cifras de dirección | Cualquiera de la subcuenta | Quien ve la pantalla |

## Lo mismo para closers y colaboradoras

La regla es una sola: el lead es suyo si es su setter, su closer o quien lo captó.

| Puesto       | Antes                                                                                    | Ahora                                                    |
| ------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| Setter       | Sin Cobros ni Reservas                                                                   | Las tiene, con sus leads                                 |
| Closer       | Cobros y agendas de todos; con ficha de colaboradora, solo los captados y no sus cierres | Sus cierres y sus captados, en todas las pantallas       |
| Colaboradora | Sin ficha activa, Cobros daba error                                                      | Las mismas pantallas, solo con sus personas              |
| Usuarios     | «Todo el equipo» se podía elegir para estos puestos                                      | Fijo en «Solo lo suyo»; se guarda así al editar la ficha |
