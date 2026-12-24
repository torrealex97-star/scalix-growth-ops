/**
 * Gasto de una campaña MANUAL que corresponde a un mes.
 *
 * El formulario guarda el gasto ACUMULADO de la campaña, pero Finanzas va por meses. Apuntar el acumulado
 * entero en cada mes lo contaría varias veces (300 € en noviembre y 500 € acumulados en diciembre sumarían
 * 800 €). A este mes le toca el acumulado menos lo ya apuntado en los demás meses.
 *
 * `null` = el acumulado es menor que lo ya apuntado: hay que corregir un mes anterior y eso lo decide una persona.
 */
export function gastoDelMes(acumulado: number, apuntadoEnOtrosMeses: readonly number[]): number | null {
  const centimos = (n: number) => Math.round(n * 100)
  const resto = centimos(acumulado) - apuntadoEnOtrosMeses.reduce((s, n) => s + centimos(n), 0)
  return resto < 0 ? null : resto / 100
}
