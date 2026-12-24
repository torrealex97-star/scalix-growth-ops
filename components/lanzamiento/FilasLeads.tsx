import { Estado, FilaFicha, Persona, Tabla } from '@/components/cobros/tabla'
import { formatDateTime, formatNumber } from '@/lib/utils'
import { tonoNota, type LeadDetalle } from './tipos'

const Hito = ({ v }: { v: boolean | null }) =>
  v ? (
    <span className="font-medium text-foreground">Sí</span>
  ) : (
    <span className="text-muted-foreground">{v === null ? 'Sin dato' : '—'}</span>
  )

/** Personas apuntadas: la fila entera abre su ficha. */
export function FilasLeads({
  leads,
  titulo,
  onAbrir,
}: {
  leads: LeadDetalle[]
  titulo: string
  onAbrir: (l: LeadDetalle) => void
}) {
  return (
    <Tabla columnas={[titulo, 'Anuncio', 'Nota', 'Confirmó', 'Agendó', 'Compró']} minimo="min-w-[780px]">
      {leads.map((l) => (
        <FilaFicha key={l.id} href={null} onAbrir={() => onAbrir(l)}>
          <td className="p-3">
            <Persona
              href={null}
              onAbrir={() => onAbrir(l)}
              nombre={l.nombre || 'Sin nombre'}
              detalle={`${formatDateTime(l.fecha)}${l.email || l.phone ? ` · ${l.email ?? l.phone}` : ''}`}
            />
          </td>
          <td className="max-w-[14rem] truncate p-3 text-muted-foreground" title={l.anuncio ?? undefined}>
            {l.anuncio ?? '—'}
          </td>
          <td className="p-3">
            {l.quality === null ? (
              <Estado tono="gris">Sin encuesta</Estado>
            ) : (
              <Estado tono={tonoNota(l.quality)}>{formatNumber(l.quality, { maximumFractionDigits: 1 })} / 10</Estado>
            )}
          </td>
          <td className="p-3">
            <Hito v={l.confirmado} />
          </td>
          <td className="p-3">
            <Hito v={l.agendo} />
          </td>
          <td className="p-3">
            <Hito v={l.compro} />
          </td>
        </FilaFicha>
      ))}
    </Tabla>
  )
}
