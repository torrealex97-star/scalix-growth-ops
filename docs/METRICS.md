# Métricas canónicas — fuente de verdad

Este documento existe porque, antes de la Fase 5, la misma etiqueta ("ventas del
mes", "Net Revenue") tenía fórmulas distintas en pantallas distintas para el mismo
periodo. Cualquier pantalla nueva que muestre una de estas métricas debe reutilizar
la función/tabla indicada aquí — no reimplementar el cálculo.

## 1. Ventas activas (`isActiveSale`)

- **Definición**: una venta cuenta como negocio real si `status` está en
  `ACTIVE_SALE_STATUSES = ['active', 'partial_refund']`.
- **Excluye**: `refunded`, `chargeback`, `cancelled`.
- **Fuente**: `lib/analytics.ts` — `ACTIVE_SALE_STATUSES`, `isActiveSale(sale)`.
- **Consumido por**: `monthlyKpis`, `revenueByMonth`, `teamRanking`,
  `attributionBySource`, `targetValueBetween` (todos en `lib/analytics.ts`),
  `computeMonthlyPnl` (`lib/finance/pnl.ts`), Dashboard (`myFijo`), Finanzas ›
  Analítica › Resumen, Finanzas › Analítica › Cohortes, Unit Economics.
- **Regla**: cualquier query que alimente estas funciones/pantallas debe pedir
  `status` en el `select()` de Supabase. Omitirlo hace que `isActiveSale` evalúe
  `false` para toda la fila (no lanza error — hay que vigilarlo a mano).

## 2. Contracted Revenue ("ventas del mes")

- **Fórmula**: `Σ gross_amount` de ventas con `isActiveSale(s)` y
  `sale_date` en el mes `ym`.
- **Fuente de verdad**: `computeMonthlyPnl().contractedRevenue`
  (`lib/finance/pnl.ts`) y `monthlyKpis()` (`lib/analytics.ts`) — mismo filtro,
  dos consumidores.
- **Pantallas**: Dashboard, Finanzas › P&L, Finanzas › Gestoría, Finanzas ›
  Analítica › Resumen, Finanzas › Analítica › Cohortes (columna "Contratado").

## 3. Gross Revenue / Cash Collected

- **Fórmula**: `Σ gross_amount` de `collections` con `status = 'collected'` y
  `collected_at` en el mes.
- **No filtra por `isActiveSale`**: un cobro es un hecho de caja ya ocurrido;
  si la venta asociada se reembolsa después, eso se refleja en `refunds`, no
  reescribiendo el cobro histórico.
- **Fuente**: `computeMonthlyPnl().grossRevenue`.

## 4. Net Revenue (P&L) — Finanzas

- **Fórmula**: `Gross Revenue − Refunds − Discounts` (se restan una sola vez
  aquí; no se vuelven a restar en OpEx ni en ningún otro punto del pipeline).
- **Fuente**: `computeMonthlyPnl().netRevenue`.
- **Pantallas**: Finanzas › P&L, Finanzas › Gestoría, Finanzas › Analítica ›
  Resumen.
- **OJO — no confundir con "Cobros comisionables"** (sección 5): son métricas
  distintas que antes de la Fase 5 compartían el nombre "Net Revenue" en
  pantallas distintas, lo cual era la confusión original que motivó esta
  canonicalización.

## 5. "Cobros comisionables" — Analítica de ventas (embudo)

- **Fórmula**: `Σ (commissionable_amount || gross_amount)` de `collections`
  del periodo, sobre base comisionable (neto de fees/impuestos de la
  pasarela, pero **sin restar** `refunds`).
- **Fuente**: `app/[tenant]/analitica/embudo/page.tsx` (`netRevenue` en el
  código; renombrado en la UI a "Cobros comisionables" tras la Fase 5).
- **Por qué existe como métrica separada**: mide calidad de lead / eficiencia
  de comisión por canal en el momento del cobro, no resultado contable del
  periodo. Se mantiene el cálculo (es válido para ese propósito) — solo se
  corrigió el nombre para dejar de colisionar con la sección 4.
- **Ratios derivados**: "Cobros/LSC" (÷ Live Sales Calls), "Cobros/BSC"
  (÷ Booked Sales Calls).

## 5 bis. Asistencia y cierre — regla única

Código: `lib/metrics/tasas-ventas.ts`. Ninguna pantalla lo recalcula; `tests/metrics/cuadre-tasas.test.mjs` compara
embudo, panel de growth, Unit Economics, agendas por persona y Mi día con los mismos datos.

- **Asistencia** = asistidas / (asistidas + no presentadas). Canceladas, reprogramadas y sin marcar no cuentan. Al lado se
  enseñan las pasadas sin marcar.
- **Objetivo de asistencia**: mínimo del 50 % en B2C y del 70 % en B2B, según Ajustes → Tipo de negocio. Sin tipo elegido no
  hay objetivo ni color.
- **Cierre sobre asistidas** = ventas / asistidas. Es el principal.
- **Cierre sobre agendas** = ventas / agendas cuya hora ya pasó, canceladas incluidas y reprogramadas fuera.
- **Cierre sobre ofertas** = ventas / ofertas presentadas, solo si la oferta está marcada en al menos el 80 % de las
  asistidas. Si no, «—» con el motivo.
- **Ventas**: activas y con closer (`cuentaComoVenta`). Se avisa de las que no tienen la cita enlazada.

El embudo de anuncios (`lib/ads/funnel.ts`) trabaja con conteos de campaña, sin no presentadas: sus porcentajes son pasos
del embudo, no la asistencia del equipo.

## 5 ter. Qué pasó con las agendas (M-07)

`lib/metrics/resultado-agendas.ts`, para Agendas → Métricas, Embudo comercial y Unit Economics.

- **Asistencia** y **no-show**: sobre citas con resultado. Suman 100 %.
- **Cancelación**: canceladas / agendas. La reprogramada no cuenta; cuenta en su nueva fecha.
- **Sin marcar** (ya pasó) y **por celebrar** van aparte. Las cinco cantidades suman el total.
- La misma llamada recibida por dos vías cuenta una vez y manda la que tiene resultado.
- **Fuente**: señal de la cita; si no trae, la del contacto; si no hay ninguna, «Sin fuente».
- **Compraron** (M-08): citas asistidas que acabaron en venta / asistidas. Cada venta cuenta en una sola cita: la enlazada
  o, sin enlace, la última a la que asistió esa persona. Solo ventas de verdad (`cuentaComoVenta`, MONEY.md D8).
- **Mes, día y hora**: los de la cita, en hora de Madrid.

## 5 quater. Pasos del embudo y evolución — Métricas de ventas

- **Pasos** (`lib/metrics/embudo-ventas.ts`): agendadas → asistencias → con oferta → cierres. Cada % es su cifra entre la del
  paso anterior, las dos a la vista. **La asistencia del §5 bis no es un paso del embudo**: su base son solo las que vinieron
  o faltaron. Ponerla entre agendadas y asistencias daba un % que no salía de dividir lo que se veía.
- Con menos del 80 % de las ofertas marcadas, los cierres se miden desde las asistencias. Si un paso supera al anterior, se
  dice que faltan citas por marcar; nunca un % mayor de 100.
- **Reprogramadas**: fuera del total, de la gráfica y de las tasas. Cuentan en su nueva fecha.
- **Evolución** (`lib/metrics/evolucion-ventas.ts`): cada punto usa la misma función que la cifra del periodo. Agendas,
  asistencias, cierres, facturación y Cash Collected suman el total; las tasas se recalculan en cada tramo, no se promedian.
- **Agrupación** según el periodo: día hasta 62 días, semana (de lunes a domingo) hasta 184 y mes después. Las tasas, por
  semana como mínimo a partir de 8 días.
- Un día sin actividad es 0. Una tasa sin base es un hueco, no un 0 %. Lo que aún no ha pasado no se pinta, salvo agendas.

## 5 quinquies. Inicio de la setter

- **Agendas:** las suyas (`setter_id`) por fecha de la llamada, una por persona y hora. La reprogramada cuenta en su nueva
  fecha. **Cierres:** sus ventas por fecha de venta (`cuentaComoVenta`); pueden venir de una agenda anterior al periodo.
- **Cash Collected:** `canonicalCash` sobre los cobros y pagos de sus ventas, con devoluciones restadas. En la lista, lo
  cobrado de esa venta hasta hoy. **% de cierre:** cierres entre asistencias; con más cierres que asistencias, sin dato.
- **Comisión:** por fecha en que se generó, como en Comisiones. Anuladas fuera, negativas restan, D9 en lectura.
- **Comisión futura:** cuotas por cobrar de las ventas del periodo; las vencidas suman, pero sin mes. El mes es el
  de PAGO (el siguiente a la cuota), igual que en Comisiones.
- **Comisiones, cliente a cliente:** `detallePersonal`; cada mes suma lo mismo que «Mes a mes».
- **Conversaciones:** las que lleva la setter (`assignee_id`); mientras no lleve ninguna en el periodo, las de la
  subcuenta, y se dice (`ambitoDe`). Apertura: el primer mensaje es nuestro. «Con
  enlace» reconoce los del guion, los personales (`utm_term`) y Calendly; sin guion y sin ninguno, «Sin dato».

## 6. CAC de medios y facturación por cliente — Unit Economics

- **Clientes**: **contactos únicos** (`contact_id` distinto) con al menos una
  venta activa (`isActiveSale`) atribuida al canal — no número de filas de
  venta. Un mismo contacto con 2 ventas activas en el mismo canal cuenta como
  1 cliente.
- **CAC de medios** = `adspend del canal / clientes únicos del canal`. No incluye equipo ni herramientas.
- **Facturación por cliente** = facturación activa / clientes únicos. No es LTV: no descuenta costes ni es de por
  vida. LTV y LTV:CAC están retirados de la app.
- **Fuente**: `app/[tenant]/unit-economics/page.tsx` (`buildChannelRows`,
  cálculo de `totals`).
- **Periodo**: acumulado histórico total, **no filtrado por mes** — la tabla
  `campaigns` almacena adspend/impresiones/clicks/leads como acumulado desde
  el origen, no por día. No comparar estos números contra un mes concreto de
  otra pantalla (aviso visible en la propia página).

## 7. Cohortes de cobro (30/60/90/180 días)

- **Contratado**: igual que la sección 2 (`isActiveSale`, por mes de
  `sale_date`).
- **% cobrado a Nd**: `Σ gross_amount` de `collections` con
  `status = 'collected'` y `collected_at − sale_date ≤ N días`, dividido entre
  "Contratado" de esa cohorte.
- **Clientes**: **contactos únicos** (`contact_id` distinto) con al menos una
  venta activa en el mes de la cohorte — no filas de venta. Un contacto con
  2+ ventas activas en el mismo mes cuenta como 1 cliente (misma regla que
  Unit Economics, sección 6). Una venta sin `contact_id` suma a "Contratado"
  pero no a "Clientes".
- **Fuente**: `lib/finance/cohortes.ts` (`buildCohorts`), que consume
  `app/[tenant]/finanzas/analitica/cohortes/page.tsx`. Prueba en
  `tests/cohortes.test.mjs`.

## 8. MER / ROAS

- **ROAS** tiene dos lecturas: **con lo cobrado** (lo cobrado hasta hoy / inversión) y **con lo facturado** (importe
  contratado de las ventas / la misma inversión). Las tarjetas de Ads, Marketing y Negocio (MER) muestran las dos
  juntas; el objetivo de ROAS se compara solo con lo cobrado. Las tablas de detalle (Atribución y la tabla por canal
  de Unit Economics) siguen mostrando solo lo cobrado y lo dicen en la cabecera.
  - **Ads** (Campañas y embudo de Ads): solo las ventas atribuidas a las campañas de Meta / la inversión en anuncios.
    El resumen «Por cada euro, cuánto ha vuelto» y la columna «Vuelve por cada €» de la tabla de Campañas muestran
    también lo facturado por cada euro, debajo del valor principal (que sigue siendo lo cobrado).
  - **Marketing** (Unit Economics): los cierres de contactos con campaña / toda la inversión en marketing.
  - **Negocio** (MER en Unit Economics): todo el negocio (incluye ventas sin atribuir) / toda la inversión del negocio.
  - La inversión es, en los tres ámbitos, el gasto publicitario de Meta (decisión de producto, 2026-12-31).
- **Lo cobrado de cada venta** sale solo de `lib/canonical/cobrado-por-venta.ts`: neto de devoluciones y sin contar dos
  veces un pago que está en Stripe y en cobros internos.
- **Campañas, Atribución y el asistente** comparten `lib/meta/revenue-attribution-load.ts`: agendas del periodo,
  sus ventas y su cobro. El gasto incluye las campañas que no trajeron ninguna agenda.
- **Unit Economics** usa el mismo cobro por venta, pero atribuye por la campaña guardada en el contacto e incluye canales
  que no son Meta. Por eso su ROAS puede no coincidir con el de Campañas.
- **ROAS según Meta** es el valor de compra que declara Meta. No se compara con el anterior.
- **MER** = todo lo cobrado en el periodo / toda la inversión. Incluye ventas sin atribuir.

## 9. Voz del cliente («Qué dicen…»)

- Cuenta solo lo que la persona **escribió o dijo**: preguntas abiertas sobre motivos, miedos o metas, y objeciones de la
  llamada de ventas. Una opción de botón es texto nuestro y no cuenta (`respuestasDeBoton`).
- El feedback de módulos habla del temario, no del cliente: solo entran preguntas de texto que pregunten por motivos,
  miedos o metas (`preguntasDeVoz`).
- Un tema exige la queja o el deseo, no una palabra suelta. Base menor de 5 personas = «sin datos suficientes»; menos de
  20, «3 de 8» en vez de porcentaje.
- Sigue el filtro de la página y cuenta a quien **aplicó** en él (`lib/insights/quien-aplico.ts`): el día en que envió el
  formulario; si contestó al reservar, el de la reserva; si no consta, el alta. La pantalla dice formulario, pregunta y
  fechas.

## Reglas para no romper esto otra vez

1. Si una pantalla nueva necesita "ventas del mes" / "clientes" / "revenue",
   importa la función de `lib/analytics.ts` o `lib/finance/pnl.ts` — no
   reimplementes el filtro de status a mano.
2. Si necesitas una métrica que suena igual a una de las de arriba pero es
   conceptualmente distinta (otra base, otro periodo, otro propósito), dale
   un nombre distinto en la UI. No fuerces la fusión de dos conceptos solo
   porque compartían etiqueta.
3. Cualquier `select()` de Supabase que alimente `isActiveSale` debe incluir
   `status` explícitamente.
4. Los tests dorados en `tests/metrics/` (`npm run test:metrics`) fijan el
   comportamiento esperado de `computeMonthlyPnl` y de la lógica de clientes
   únicos — si cambias una fórmula de esta lista, actualiza también el test y
   este documento en el mismo commit.

## Cash Collected medio — definición solicitada, 28-sep-2026

En Negocio/Ventas de Unit Economics y en el dashboard principal: **promedio del primer pago confirmado de cada venta nueva del periodo**, usando `promedioPrimerPago` en `lib/finance/nuevo-vs-recurrente.ts`. Se consulta el historial completo de cobros internos vinculados por `sale_id`, se elige una sola transacción inicial por venta y se excluyen cuotas posteriores y ventas antiguas. Solo ventas activas, sin reservas abiertas. No se sustituyen importes faltantes por cero: si falta identificar el primer pago de alguna venta, se muestra `—`. Esta aclaración del usuario sustituye la interpretación anterior de cash total del periodo dividido por ventas.

Coste por venta = inversión / ventas; se distingue de CAC (clientes únicos, §6). El bloque Asistencia usa la §5 ter.

En el embudo de Ads esa cifra se llama **Coste por cierre** (inversión / cierres) y tiene tarjeta propia junto a ROAS. No se llama CAC: el CAC de medios (gasto / clientes únicos del canal, §6) sigue en Unit Economics. El campo `campaign_targets.target_cac` guarda el objetivo de esa tarjeta.
