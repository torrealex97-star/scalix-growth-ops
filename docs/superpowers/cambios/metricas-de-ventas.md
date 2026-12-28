# Métricas de ventas

Pedido: rediseñar la pantalla entera, que con las métricas añadidas ya no se leía, y corregir lo que no tenía sentido.

![Antes y después](img/v-86-metricas-ventas.png)

![Móvil](img/v-87-metricas-ventas-movil.png)

Datos inventados.

| Qué              | Antes                                                      | Ahora                                                                                    |
| ---------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Embudo           | Entre agendadas y asistencias, un % con otra base          | Cada % sale de dividir las dos cifras que se ven                                         |
| Agendas perdidas | No se veía dónde se iban                                   | «Qué pasó con las agendas»: cinco partes que suman el total y la mayor fuga en una frase |
| Total de agendas | El embudo y la gráfica no coincidían por las reprogramadas | La misma cifra en toda la pantalla                                                       |
| Filtros          | Periodo arriba y día, semana o mes en Evolución            | Uno, arriba. La agrupación sale del periodo                                              |
| Evolución        | 4 métricas                                                 | 18: 5 cantidades, con Cash Collected, y 13 tasas y medias                                |
| Tasas y KPI      | Tarjetas sueltas en varios bloques                         | Cuatro grupos según el momento: antes de la llamada, en la llamada, cierre y dinero      |
| Equipo           | % sin base                                                 | Cada % con su base debajo                                                                |
| Origen y región  | Tabla y tarjetas                                           | Barras a escala                                                                          |

## Ninguna métrica se ha quitado

Cierres, facturación, ticket medio, Cash Collected, pipeline activo y cerrado, pendientes, seguimientos, depósitos,
devoluciones, asistencia, no-show, cancelación, los tres cierres, contacto, primer contacto, agenda, ofertas, pago único,
Cash Collected sobre facturado, origen de las ventas, equipo, región y respuestas del formulario. Pipeline activo,
seguimientos y depósitos siguen saliendo solo si la subcuenta los registra.

Se retira el aviso del tipo de llamada: no cambiaba ninguna cifra de esta pantalla.

Reglas de cálculo: `docs/METRICS.md` §5 quater.
