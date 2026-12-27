'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import type { RecuentoPerfil } from '@/lib/conversiones/perfil'
import { formatNumber } from '@/lib/utils'
import { guardarAjustes, pedir, type Conversiones } from './guardar'
import { Apartado, Aviso, Ficha, FilaInterruptor } from './piezas'

/** Meta recomienda unas 50 conversiones por semana y conjunto de anuncios para salir del aprendizaje. */
const POR_SEMANA = 50

/** De quién se avisa a las plataformas: quién encaja, cuántas son y el interruptor. */
export function FichaPerfil({
  tenant,
  conv,
  onCambio,
}: {
  tenant: string
  conv: Conversiones
  onCambio: () => Promise<void>
}) {
  const [n, setN] = useState<RecuentoPerfil | null | undefined>(undefined)
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    const ac = new AbortController()
    pedir<{ perfil: RecuentoPerfil }>(
      `/api/${tenant}/evergreen/settings/integraciones/conversiones?perfil=1`,
      'GET',
      undefined,
      ac.signal
    ).then(
      (r) => setN(r.perfil),
      () => !ac.signal.aborted && setN(null)
    )
    return () => ac.abort()
  }, [tenant])

  const cambiar = async (solo: boolean) => {
    setOcupado(true)
    try {
      await guardarAjustes(tenant, { CONVERSIONES_PERFIL: solo ? 'cualificados' : 'todos' })
      toast.success(solo ? 'Solo se avisa de quien encaja' : 'Se avisa de todos los leads')
      await onCambio()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se ha podido guardar')
    } finally {
      setOcupado(false)
    }
  }
  const semana = n ? Math.round((n.si / 30) * 7) : 0

  return (
    <Ficha
      titulo="Solo leads cualificados"
      queEs="Las plataformas buscan a más personas como las que les cuentas. Si no encajan, mejor que no lo sepan."
    >
      <Apartado>
        <FilaInterruptor
          titulo="Avisar solo de quien encaja"
          detalle="Quien no encaja no llega a Meta, TikTok ni Google Ads: ni su lead, ni su agenda, ni su llamada."
          activo={conv.estado.soloCualificados}
          disabled={ocupado}
          onCambiar={(v) => void cambiar(v)}
        />
      </Apartado>
      <Apartado titulo="Quién encaja">
        <ul className="list-disc space-y-1.5 pl-4 text-sm text-muted-foreground">
          <li>En el formulario dice que quiere cambiar su situación y que ingresa 1.000 € al mes o más.</li>
          <li>Si el closer la marca como no cualificada, deja de contar.</li>
          <li>Si el formulario no lo pregunta, no se avisa hasta que el closer marque que le presentó la oferta.</li>
          <li>Quien compra se avisa siempre.</li>
        </ul>
      </Apartado>
      <Apartado titulo="Últimos 30 días">
        {n === undefined ? (
          <Skeleton className="h-24 w-full" />
        ) : n === null ? (
          <p className="text-sm text-muted-foreground">No se ha podido contar. Cierra y vuelve a abrir.</p>
        ) : n.total === 0 ? (
          <p className="text-sm text-muted-foreground">Nadie ha enviado un formulario conectado a la app.</p>
        ) : (
          <>
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
              <span className="bg-brand-500" style={{ flexGrow: n.si }} />
              <span className="bg-foreground/25" style={{ flexGrow: n.no }} />
              <span className="bg-foreground/10" style={{ flexGrow: n.sinDato }} />
            </div>
            <dl className="space-y-1.5 text-sm">
              {(
                [
                  ['Encajan', n.si, 'bg-brand-500'],
                  ['No encajan', n.no, 'bg-foreground/25'],
                  ['No se sabe', n.sinDato, 'bg-foreground/10'],
                ] as const
              ).map(([t, v, c]) => (
                <div key={t} className="flex items-center gap-2">
                  <span className={`h-2 w-2 rounded-full ${c}`} aria-hidden />
                  <dt className="flex-1 text-muted-foreground">{t}</dt>
                  <dd className="font-medium tabular-nums">{formatNumber(v)}</dd>
                </div>
              ))}
            </dl>
            {conv.estado.soloCualificados && semana < POR_SEMANA && (
              <Aviso>
                Son unas {formatNumber(semana)} por semana. Meta aprende mejor con unas {POR_SEMANA} por conjunto de
                anuncios: junta campañas para que los avisos no se repartan y dale más tiempo antes de juzgar.
              </Aviso>
            )}
          </>
        )}
      </Apartado>
    </Ficha>
  )
}
