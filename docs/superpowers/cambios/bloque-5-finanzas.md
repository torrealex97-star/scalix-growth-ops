# Ficha de cambio: Comisiones y Finanzas

> **Construida el 24-dic-2026.** TESTED con tests y navegador simulado con datos inventados (dirección, closer y
> colaboradora; escritorio, móvil, tema claro). Falta verla en producción.

| Pantalla           | Antes                                     | Después                                       |
| ------------------ | ----------------------------------------- | --------------------------------------------- |
| Comisiones         | ![Antes](img/v-32-comisiones-antes.png)   | ![Después](img/v-33-comisiones-despues.png)   |
| Resumen financiero | ![Antes](img/v-34-resumen-antes.png)      | ![Después](img/v-35-resumen-despues.png)      |
| Gastos             | ![Antes](img/v-36-gastos-antes.png)       | ![Después](img/v-37-gastos-despues.png)       |
| Conciliación       | ![Antes](img/v-38-conciliacion-antes.png) | ![Después](img/v-39-conciliacion-despues.png) |
| Proyección de caja | ![Antes](img/v-40-proyeccion-antes.png)   | ![Después](img/v-41-proyeccion-despues.png)   |

Con la misma idea: Cobros, Registrar cobro, Devoluciones, Facturas, Gestoría, I&G, Cohortes y Socios.

## Fallos corregidos

- **Devoluciones y Registrar cobro:** el buscador de ventas no buscaba. Ahora encuentra a la persona y propone el importe
  que falta o que se puede devolver.
- **Gestoría:** «Ver/Descargar» no abría ninguna factura (usaba la ruta de un archivo privado como enlace). La cifra del
  resultado salía cortada y las partidas que se enseñaban no sumaban el resultado: faltaban las comisiones del equipo.
- **Comisiones:** «lo que hay que pagar este mes» dependía del filtro de fechas. Con «Este mes» puesto dejaba fuera casi
  todo, porque lo que se paga en diciembre se generó en noviembre.
- **Gastos:** al borrar se eliminaba la factura antes que el gasto, así que un borrado rechazado la perdía. Si la factura
  no se podía subir, el gasto se creaba sin ella. Un doble clic podía crear dos. El nombre del archivo se limpia de
  tildes y símbolos antes de subirlo.
- **Conciliación, Facturas y Gastos:** un error de lectura salía como «0». Ahora se dice y se puede reintentar.

## Qué responde cada pantalla

- **Comisiones:** qué hay que pagar este mes y a quién; las dos tarjetas suman lo mismo. Quien cobra ve «Lo que cobras».
- **Resumen financiero y Gestoría:** cuánto entra, en qué se va y qué queda, con la misma pieza y el mismo cálculo que I&G
  (`lib/finance/pnl.ts`). Los impuestos no restan (es antes de impuestos) y se dice aparte.
- **Proyección:** qué vence cada semana. Lo ya vencido va en un aviso, no mezclado con lo previsto.
- **Cohortes:** mapa de calor de velocidad de cobro.
- **Conciliación:** primero lo que no cuadra; la fila abre la ficha de la persona.

## Lo que ha cambiado de sitio

- «Reparar comisiones» pide confirmación y explica qué hace. «Crear los gastos fijos de este mes» está en el menú «…».
- En Gastos, el reparto por categorías sale una vez (antes, dos) y la evolución diaria queda plegada.
- En Resumen, el detalle de cobros y los sueldos quedan plegados.

No se ha cambiado ninguna fórmula de dinero, ningún dato guardado ni ningún permiso.
