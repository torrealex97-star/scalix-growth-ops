'use client'

import type { ReactNode } from 'react'
import { AlertTriangle, CheckCircle2, History } from 'lucide-react'
import {
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  sinDecimales,
  type AccionFila,
} from '@/components/cobros/tabla'
import { costeMedio, porEuro } from '@/components/marketing/graficas'
import type { CobradoAtribuido } from '@/lib/hooks/useCobradoAtribuido'
import { tonoRetorno, type FilaCampana } from '@/lib/marketing/retorno'
import type { Campaign } from '@/lib/types/database'
import { formatCurrency, formatNumber, formatPercent } from '@/lib/utils'

const div = (a: number, b: number): number | null => (b > 0 ? a / b : null)
const eur = (n: number | null) => (n === null ? '—' : formatCurrency(n))

export function TablaCampanas({
  filas,
  estado,
  vacio,
  objetivoRoas,
  objetivoCpl,
  detalle,
  previos,
  onAbrir,
  acciones,
}: {
  filas: FilaCampana[]
  estado: CobradoAtribuido['estado']
  vacio: string
  objetivoRoas: number | null
  objetivoCpl: number | null
  /** Segunda línea bajo el nombre: canal, estado y, si hay varias, cuenta. */
  detalle: (c: Campaign) => string
  previos: (c: Campaign) => string[]
  onAbrir: (c: Campaign) => void
  acciones: (c: Campaign) => (AccionFila | false | null)[]
}) {
  return (
    <Tabla
      minimo="min-w-[900px]"
      columnas={[
        'Campaña',
        'Gasto',
        'Leads',
        'Asistieron',
        'Por llamada asistida',
        'Ventas',
        'Cobrado',
        'Vuelve por cada €',
        <span key="acciones" className="sr-only">
          Acciones
        </span>,
      ]}
    >
      {filas.length === 0 && <FilaVacia columnas={9}>{vacio}</FilaVacia>}
      {filas.map((f) => {
        const c = f.campana
        const cpl = div(f.gasto, f.leads)
        const cplAlto = !!objetivoCpl && cpl !== null && cpl > objetivoCpl
        // Desfase entre lo que reporta Meta y los leads que de verdad han entrado en la app.
        const desfase = f.leads > 0 && Math.abs(f.leads - (c.funnel_leads || 0)) >= Math.max(3, f.leads * 0.2)
        const antes = previos(c)
        const r = f.resultado
        const hueco = (
          <span className="text-muted-foreground" title={f.esMeta ? undefined : 'Solo se sabe en las campañas de Meta'}>
            {f.esMeta && estado === 'cargando' ? '…' : '—'}
          </span>
        )
        const dato = (v: ReactNode) => <td className="p-3 tabular-nums">{r ? v : hueco}</td>
        return (
          <FilaFicha key={c.id} href={null} onAbrir={f.esMeta ? () => onAbrir(c) : undefined}>
            <td className="max-w-[260px] p-3">
              <div className="flex items-center gap-1.5">
                <Persona
                  href={null}
                  onAbrir={f.esMeta ? () => onAbrir(c) : undefined}
                  nombre={c.name}
                  detalle={detalle(c)}
                />
                {antes.length > 0 && (
                  <span title={`Renombrada en Meta. Antes: ${antes.join(' · ')}`}>
                    <History className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-label="Renombrada en Meta" />
                  </span>
                )}
              </div>
            </td>
            <td className="p-3 tabular-nums">{sinDecimales(f.gasto)}</td>
            <td className="p-3 tabular-nums">
              <span className="inline-flex items-center gap-1 font-medium">
                {formatNumber(f.leads)}
                {f.esMeta && desfase && (
                  <span title={`Meta dice ${f.leads}; en la app han entrado ${c.funnel_leads || 0}. Revisa los UTM.`}>
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-400" aria-label="Los leads no cuadran con Meta" />
                  </span>
                )}
              </span>
              <span
                className={`block whitespace-nowrap text-xs ${cplAlto ? 'text-red-400' : 'text-muted-foreground'}`}
                title={cplAlto ? `Por encima del objetivo: ${sinDecimales(objetivoCpl)}` : undefined}
              >
                {cpl === null ? '—' : `${costeMedio(cpl)} c/u`}
              </span>
            </td>
            {dato(r && formatNumber(r.shows))}
            {dato(f.porAsistida === null ? '—' : costeMedio(f.porAsistida))}
            {dato(r && formatNumber(r.sales))}
            {dato(r && sinDecimales(r.cashCollected))}
            {dato(
              f.retorno === null ? (
                <span className="text-muted-foreground">Sin gasto</span>
              ) : (
                <>
                  <Estado tono={tonoRetorno(f.retorno, objetivoRoas)}>{porEuro(f.retorno)}</Estado>
                  <span className="mt-0.5 block whitespace-nowrap text-xs text-muted-foreground">
                    Facturado: {f.retornoFacturado === null ? '—' : porEuro(f.retornoFacturado)}
                  </span>
                </>
              )
            )}
            <td className="p-3 text-right">
              <MenuFila etiqueta={`Acciones de ${c.name}`} acciones={acciones(c)} />
            </td>
          </FilaFicha>
        )
      })}
    </Tabla>
  )
}

/** Lo que mira quien toca los anuncios: subasta y clic, seguidores y si el gasto está en Finanzas. */
export function DetalleAnuncios({
  filas,
  contabilizada,
  periodo,
}: {
  filas: FilaCampana[]
  contabilizada: (c: Campaign) => boolean
  periodo: string
}) {
  return (
    <Tabla
      columnas={['Campaña', 'CPM', 'CPC', 'CTR', 'Leads en la app', 'Seguidores', '€ por seguidor', 'En Finanzas']}
    >
      {filas.map(({ campana: c, esMeta: isMeta }) => {
        const cpm = c.impressions > 0 ? (c.adspend / c.impressions) * 1000 : null
        const cpc = div(c.adspend, c.clicks)
        const ctr = div(c.clicks * 100, c.impressions)
        const seguidores = c.followers || 0
        return (
          <tr key={c.id} className="border-b border-border/50 last:border-0">
            <td className="max-w-[260px] truncate p-3">{c.name}</td>
            <td className="p-3 tabular-nums">{eur(cpm)}</td>
            <td className="p-3 tabular-nums">{eur(cpc)}</td>
            <td className="p-3 tabular-nums">{formatPercent(ctr, 2)}</td>
            <td className="p-3 tabular-nums">{formatNumber(c.funnel_leads || 0)}</td>
            <td className="p-3 tabular-nums">{seguidores > 0 ? formatNumber(seguidores) : '—'}</td>
            <td className="p-3 tabular-nums">{eur(div(c.adspend, seguidores))}</td>
            <td className="p-3 text-xs">
              {isMeta ? (
                <span className="whitespace-nowrap text-muted-foreground">Se apunta sola</span>
              ) : contabilizada(c) ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3 w-3" aria-hidden /> Apuntado ({periodo})
                </span>
              ) : (
                <span className="text-muted-foreground">Pendiente</span>
              )}
            </td>
          </tr>
        )
      })}
    </Tabla>
  )
}
