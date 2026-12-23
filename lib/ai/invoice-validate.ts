// VALIDACIÓN DE FACTURAS — capa PURA (sin BD ni red), portada del aprendizaje de IA WINNERS (21-dic).
//
// La lectura con IA es una SUGERENCIA. Esta capa contrasta lo leído en el PDF con la ficha de la
// persona y con lo que se declaró al subir la factura, para que finanzas vea en rojo lo que no
// cuadra: nombre y NIF del emisor, IBAN (dígito de control mod 97), país ↔ IBAN, SWIFT/BIC,
// routing ABA (dígito de control), número de factura, importe total y —cuando se conoce— el
// importe que corresponde por sus comisiones.
//
// Dos niveles: `ok` (todo bien) y `okParaPagar` (todo bien salvo los fallos marcados `cobro`,
// que son de país o datos bancarios; si ya se pagó, finanzas debe poder dejarlo registrado).

export type DatosFicha = {
  nombre: string | null
  dni: string | null
  direccion: string | null
  pais?: string | null
  iban?: string | null
  swift?: string | null
  routing?: string | null
  cuenta?: string | null
}

export type LecturaFactura = {
  emisorNombre: string | null
  emisorIdFiscal: string | null
  pais: string | null
  iban: string | null
  swift: string | null
  routing: string | null
  cuenta: string | null
  numeroFactura: string | null
  total: number | null
  moneda: string | null
}

export type FacturaDeclarada = {
  numero: string | null
  importe: number | null
  /** Importe esperado (p. ej. comisiones generadas). Si no se conoce, la comprobación no se hace. */
  importeEsperado?: number | null
  tienePdf: boolean
}

export type CheckFactura = { ok: boolean; texto: string; cobro?: boolean }
export type ValidacionFactura = { ok: boolean; okParaPagar: boolean; checks: CheckFactura[] }

export type ExtraidoParaLectura = {
  counterparty?: string | null
  counterparty_tax_id?: string | null
  counterparty_bank_account?: string | null
  invoice_number?: string | null
  amount?: number | null
  currency?: string | null
}

// Países que pagan por IBAN (zona SEPA y similares).
const PAISES_IBAN = new Set([
  'AD',
  'AT',
  'BE',
  'BG',
  'CH',
  'CY',
  'CZ',
  'DE',
  'DK',
  'EE',
  'ES',
  'FI',
  'FR',
  'GB',
  'GR',
  'HR',
  'HU',
  'IE',
  'IS',
  'IT',
  'LI',
  'LT',
  'LU',
  'LV',
  'MC',
  'MT',
  'NL',
  'NO',
  'PL',
  'PT',
  'RO',
  'SE',
  'SI',
  'SK',
  'SM',
])

export function normalizeIban(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[\s-]/g, '').toUpperCase()
}

/** Formato IBAN y dígito de control (mod 97). Detecta la mayoría de erratas al teclearlo. */
export function isValidIban(raw: string | null | undefined): boolean {
  const iban = normalizeIban(raw)
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(iban)) return false
  const reordenado = iban.slice(4) + iban.slice(0, 4)
  const numerico = reordenado.replace(/[A-Z]/g, (c) => String(c.charCodeAt(0) - 55))
  let resto = 0
  for (const d of numerico) resto = (resto * 10 + Number(d)) % 97
  return resto === 1
}

export function paisDeIban(iban: string | null | undefined): string | null {
  const n = normalizeIban(iban)
  return /^[A-Z]{2}/.test(n) ? n.slice(0, 2) : null
}

export const isValidSwift = (raw: string | null | undefined): boolean =>
  /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/.test((raw ?? '').replace(/\s/g, '').toUpperCase())

/** ABA routing number (EE. UU.): 9 dígitos y suma ponderada 3-7-1 múltiplo de 10. */
export function isValidRouting(raw: string | null | undefined): boolean {
  const r = (raw ?? '').replace(/\D/g, '')
  if (r.length !== 9) return false
  const w = [3, 7, 1, 3, 7, 1, 3, 7, 1]
  return r.split('').reduce((s, d, i) => s + Number(d) * w[i], 0) % 10 === 0
}

const cuentaOk = (raw: string | null | undefined): boolean =>
  /^[A-Za-z0-9-]{4,34}$/.test((raw ?? '').replace(/\s/g, ''))

/** Palabras normalizadas (sin acentos, minúsculas) para comparar nombres. */
export function palabrasComparables(raw: string | null | undefined): string[] {
  return (raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/)
    .filter((x) => x.length > 1)
}

export function normalizarIdFiscal(raw: string | null | undefined): string {
  return (raw ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
}

/** El texto libre de la IA se separa en IBAN (si tiene forma de IBAN) o número de cuenta. */
export function parsearCuentaBancaria(raw: string | null | undefined): { iban: string | null; cuenta: string | null } {
  const limpio = normalizeIban(raw)
  if (!limpio) return { iban: null, cuenta: null }
  if (/^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(limpio)) return { iban: limpio, cuenta: null }
  return { iban: null, cuenta: limpio }
}

export function lecturaDeExtraido(e: ExtraidoParaLectura | null | undefined): LecturaFactura | null {
  if (!e) return null
  const banco = parsearCuentaBancaria(e.counterparty_bank_account)
  return {
    emisorNombre: (e.counterparty ?? '').trim() || null,
    emisorIdFiscal: (e.counterparty_tax_id ?? '').trim() || null,
    pais: null,
    iban: banco.iban,
    swift: null,
    routing: null,
    cuenta: banco.cuenta,
    numeroFactura: (e.invoice_number ?? '').trim() || null,
    total: typeof e.amount === 'number' && Number.isFinite(e.amount) ? e.amount : null,
    moneda: (e.currency ?? '').trim().toUpperCase() || null,
  }
}

export type FilaComision = {
  commission_amount: number | string | null
  status?: string | null
  direction?: string | null
  liquidation_month?: string | null
}

/** Comisiones generadas cuyo mes de liquidación es `ym` (mismo criterio que el libro de comisiones). */
export function importeComisionesEsperado(filas: readonly FilaComision[], ym: string): number {
  let total = 0
  for (const f of filas) {
    if (f.status === 'cancelled') continue
    if (String(f.liquidation_month ?? '').slice(0, 7) !== ym) continue
    const importe = Number(f.commission_amount ?? 0)
    if (!Number.isFinite(importe)) continue
    total += f.direction === 'negative' ? -importe : importe
  }
  return Math.round(total * 100) / 100
}

const cents = (n: number) => Math.round(n * 100)
const euros = (n: number | null | undefined) => (n == null ? '—' : `${n.toFixed(2)} €`)

export function validarFactura(args: {
  ficha?: DatosFicha | null
  factura: FacturaDeclarada
  lectura?: LecturaFactura | null
}): ValidacionFactura {
  const { ficha, factura, lectura } = args
  const checks: CheckFactura[] = []
  const add = (ok: boolean, bien: string, mal: string) => checks.push({ ok, texto: ok ? bien : mal })
  // Igual, pero marcando el fallo como de datos de cobro (no impide marcar pagada).
  const addCobro = (ok: boolean, bien: string, mal: string) => checks.push({ ok, texto: ok ? bien : mal, cobro: true })

  if (ficha) {
    const palabras = (ficha.nombre ?? '').trim().split(/\s+/).filter(Boolean)
    add(palabras.length >= 2, 'Nombre completo', 'Falta el nombre completo (nombre y apellidos)')
    add(!!ficha.dni?.trim(), 'Documento de identidad / ID fiscal', 'Falta el DNI / ID fiscal')
    add(!!ficha.direccion?.trim(), 'Dirección', 'Falta la dirección')

    const iban = normalizeIban(ficha.iban)
    const pais = (ficha.pais ?? '').trim().toUpperCase() || paisDeIban(iban)
    if (pais) addCobro(true, `País de cobro: ${pais}`, '')
    else addCobro(false, '', 'Falta el país de cobro')

    if (iban) {
      if (!isValidIban(iban)) addCobro(false, '', 'El IBAN de la ficha no es válido (revisa los dígitos)')
      else if (pais && PAISES_IBAN.has(pais) && paisDeIban(iban) !== pais) {
        addCobro(false, '', `El IBAN es de ${paisDeIban(iban)} pero el país de cobro es ${pais}`)
      } else addCobro(true, 'IBAN válido', '')
    } else if (pais && PAISES_IBAN.has(pais)) {
      addCobro(false, '', `Falta el IBAN (en ${pais} se paga por IBAN)`)
    }
    if (ficha.swift) addCobro(isValidSwift(ficha.swift), 'SWIFT/BIC válido', 'El SWIFT/BIC de la ficha no es válido')
    if (ficha.routing) {
      addCobro(
        isValidRouting(ficha.routing),
        'Routing number válido',
        'El routing number de la ficha no es válido (9 dígitos, ABA)'
      )
    }
    if (ficha.cuenta && !cuentaOk(ficha.cuenta)) {
      addCobro(false, '', 'El número de cuenta de la ficha no es válido')
    }
  }

  // Contraste del PDF leído con la ficha y con lo declarado.
  const l = lectura ?? null
  if (l) {
    if (l.emisorNombre) {
      if (ficha?.nombre) {
        const a = palabrasComparables(l.emisorNombre)
        const b = new Set(palabrasComparables(ficha.nombre))
        const coincide = b.size > 0 && a.filter((x) => b.has(x)).length >= Math.min(2, b.size)
        add(
          coincide,
          'El PDF está a su nombre',
          `El nombre del PDF (${l.emisorNombre}) no coincide con el de su ficha (${ficha.nombre})`
        )
      } else add(true, `Emisor en el PDF: ${l.emisorNombre}`, '')
    } else add(false, '', 'En el PDF no aparece el nombre de quien factura')

    if (l.emisorIdFiscal) {
      if (ficha?.dni) {
        add(
          normalizarIdFiscal(l.emisorIdFiscal) === normalizarIdFiscal(ficha.dni),
          'ID fiscal del PDF coincide',
          `El ID fiscal del PDF (${l.emisorIdFiscal}) no coincide con el de su ficha`
        )
      } else add(true, 'ID fiscal en el PDF', '')
    } else add(false, '', 'En el PDF no aparece el DNI / ID fiscal')

    const ibanPdf = normalizeIban(l.iban)
    if (ibanPdf) {
      if (!isValidIban(ibanPdf)) addCobro(false, '', 'El IBAN que pone el PDF no es válido')
      else if (ficha?.iban && ibanPdf !== normalizeIban(ficha.iban)) {
        addCobro(false, '', 'El IBAN del PDF no coincide con el de su ficha')
      } else addCobro(true, 'IBAN del PDF válido', '')
    }
    if (l.swift) addCobro(isValidSwift(l.swift), 'SWIFT/BIC del PDF válido', 'El SWIFT/BIC del PDF no es válido')
    if (l.routing) {
      addCobro(isValidRouting(l.routing), 'Routing del PDF válido', 'El routing number del PDF no es válido')
      if (ficha?.routing && l.routing.replace(/\D/g, '') !== ficha.routing.replace(/\D/g, '')) {
        addCobro(false, '', 'El routing number del PDF no coincide con el de su ficha')
      }
    }
    if (l.cuenta && !cuentaOk(l.cuenta)) addCobro(false, '', 'El número de cuenta del PDF no es válido')
    if (!ibanPdf && !l.swift && !l.routing && !l.cuenta) {
      addCobro(false, '', 'En el PDF no aparecen los datos bancarios donde cobrar')
    }
    if (!l.numeroFactura) add(false, '', 'En el PDF no aparece el número de factura')
    if (l.total == null) add(false, '', 'No se pudo leer el importe total en el PDF')
  }

  add(!!factura.numero?.trim(), `Factura nº ${factura.numero}`, 'Falta el número de factura')
  add(factura.importe != null && factura.importe > 0, 'Importe', 'Falta el importe de la factura')
  if (factura.importeEsperado != null) {
    const ok = factura.importe != null && cents(factura.importe) === cents(factura.importeEsperado)
    add(
      ok,
      'El importe cuadra con sus comisiones',
      `El importe (${euros(factura.importe)}) no cuadra con sus comisiones (${euros(factura.importeEsperado)})`
    )
  }
  add(factura.tienePdf, 'PDF adjunto', 'No hay PDF accesible')

  if (l) {
    if (l.numeroFactura && factura.numero) {
      add(
        l.numeroFactura.trim() === factura.numero.trim(),
        'El número del PDF coincide',
        `El número del PDF (${l.numeroFactura}) no coincide con el declarado (${factura.numero})`
      )
    }
    if (l.total != null && factura.importe != null) {
      add(
        cents(l.total) === cents(factura.importe),
        'El total del PDF coincide con el importe declarado',
        `El total del PDF (${euros(l.total)} ${l.moneda ?? ''}) no coincide con el importe declarado (${euros(factura.importe)})`
      )
    }
  }

  const ok = checks.every((x) => x.ok)
  const okParaPagar = checks.every((x) => x.ok || x.cobro === true)
  return { ok, okParaPagar, checks }
}

/** Comprobaciones fallidas en una lista de textos, para mostrarlas o dejarlas en notas. */
export function fallosDeValidacion(v: ValidacionFactura | null | undefined): string[] {
  return (v?.checks ?? []).filter((c) => !c.ok).map((c) => c.texto)
}
