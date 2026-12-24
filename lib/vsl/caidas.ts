// DÓNDE SE VA LA GENTE DE UN VÍDEO. Segundo a segundo la curva baja de punto en punto y no dice nada; por eso se mide
// cuánto cae en un tramo corto (el 5 % del vídeo) y se enseñan los tramos donde más se va.

export type Caida = { desde: number; sec: number; pct: number; perdidos: number }

/** Por debajo de esto, que se vayan 10 de cada 100 son una o dos personas. */
export const MUESTRA_CAIDAS = 20
const MINIMO = 5

export function mayoresCaidas(retention: { sec: number; pct: number }[], max = 2): Caida[] {
  const ventana = Math.max(3, Math.round(retention.length * 0.05))
  const tramos: Caida[] = []
  for (let i = ventana; i < retention.length; i++) {
    const perdidos = retention[i - ventana].pct - retention[i].pct
    if (perdidos >= MINIMO)
      tramos.push({ desde: retention[i - ventana].sec, sec: retention[i].sec, pct: retention[i].pct, perdidos })
  }
  // A igual caída, la que ocurre antes: ahí todavía queda más gente por salvar.
  tramos.sort((a, b) => b.perdidos - a.perdidos || a.sec - b.sec)
  const elegidas: Caida[] = []
  for (const t of tramos) {
    if (elegidas.length >= max) break
    if (elegidas.every((e) => t.desde >= e.sec || t.sec <= e.desde)) elegidas.push(t)
  }
  return elegidas.sort((a, b) => a.sec - b.sec)
}
