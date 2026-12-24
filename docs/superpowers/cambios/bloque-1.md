# Bloque 1 — Fichas de cambio: métricas y sistema visual

Preparado y **aprobado entero el 2026-12-24**. Publicarlo en producción necesita su propio sí. Las cifras de las imágenes
son inventadas.

| Ficha                               | Estado                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| M-02, M-03, M-04                    | Construidas y TESTED con el test de cuadre (`tests/metrics/cuadre-tasas.test.mjs`). Sin publicar |
| M-05, M-01, M-06 (una sola tarjeta) | Pendientes                                                                                       |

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

## M-06 · Una tarjeta y un test de cuadre

- **Antes:** varias tarjetas de métrica distintas y pantallas que calculan por su cuenta.
- **Después:** una tarjeta. Un test con datos fijos falla si dos pantallas dan cifras distintas para lo mismo.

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
