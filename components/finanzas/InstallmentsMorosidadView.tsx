'use client'

import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { RegistrarIntento } from '@/components/cobros/RegistrarIntento'
import { RevisarImpago } from '@/components/cobros/RevisarImpago'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  TONO,
  Tabla,
  sinDecimales,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { useCartera } from '@/components/cobros/useCartera'
import { Button } from '@/components/ui/button'
import { SearchBox, normalizeText, phoneMatches } from '@/components/ui/search-box'
import { Skeleton } from '@/components/ui/skeleton'
import { PERMISSIONS, type AppRole } from '@/lib/auth/permissions'
import { useMostrarMas } from '@/lib/hooks/useMostrarMas'
import {
  cuotasDeMorosidad,
  enLista,
  PASOS_RECLAMACION,
  type CuotaMorosidad,
  type ListaMorosidad,
  type PasoReclamacion,
} from '@/lib/payments/cartera'
import { cierraElCaso, type ClaveRevision } from '@/lib/payments/revision-cobro'
import { useSesion, useTenant } from '@/lib/tenant-context'
import { pedir } from '@/lib/ui/pedir'
import { cn, formatDate } from '@/lib/utils'

const TONO_PASO: Record<PasoReclamacion['key'], Tono> = {
  recordatorio: 'gris',
  aviso: 'marca',
  amistoso: 'ambar',
  formal: 'ambar',
  suspension: 'ambar',
  accesos: 'rojo',
  expediente: 'rojo',
  legal: 'rojo',
}

const TONO_REVISION: Record<ClaveRevision, Tono> = {
  cobrar: 'ambar',
  mas_tarde: 'ambar',
  otro_plan: 'marca',
  no_cobrar: 'gris',
  baja: 'gris',
}

const LISTAS: { key: ListaMorosidad; label: string }[] = [
  { key: 'revisar', label: 'Por revisar' },
  { key: 'hoy', label: 'Hoy' },
  { key: 'vencidas', label: 'Vencidas' },
  { key: 'mes', label: 'Este mes' },
  { key: 'proximas', label: 'Próximas' },
  { key: 'sin_enlazar', label: 'Pagadas sin enlazar' },
  { key: 'todas', label: 'Todas' },
]

const COLUMNAS = ['Cliente', 'Importe', 'Retraso', 'Toca', 'Último intento', '', '']
const suma = (q: CuotaMorosidad[]) => q.reduce((t, x) => t + x.falta, 0)
const enDias = (n: number) => (n === 1 ? '1 día' : `${n} días`)

function QueTocaHoy({ cuotas }: { cuotas: CuotaMorosidad[] }) {
  const vencidas = cuotas.filter((q) => q.estado === 'vencida' && !q.vigilada && !cierraElCaso(q.venta.revision))
  const personas = new Set(vencidas.map((q) => q.venta.contactId ?? q.venta.id)).size
  return (
    <section className="dashboard-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Qué toca hoy</h2>
        <p className="text-xs text-muted-foreground">
          {vencidas.length
            ? `${sinDecimales(suma(vencidas))} vencidos · ${vencidas.length} ${vencidas.length === 1 ? 'cuota' : 'cuotas'} de ${personas} ${personas === 1 ? 'persona' : 'personas'}`
            : 'Nada vencido'}
        </p>
      </div>
      <div className="relative mt-5">
        <div
          aria-hidden
          className="absolute left-[6%] right-[6%] top-[21px] hidden h-[3px] rounded-full opacity-50 lg:block"
          style={{
            background: 'hsl(var(--border))',
          }}
        />
        <ol className="relative grid grid-cols-4 gap-x-2 gap-y-5 lg:grid-cols-8">
          {PASOS_RECLAMACION.map((p) => {
            const suyas = cuotas.filter((q) => q.paso?.key === p.key)
            const c = TONO[TONO_PASO[p.key]]
            return (
              <li key={p.key} className="text-center">
                <span
                  className={cn(
                    'mx-auto grid h-11 w-11 place-items-center rounded-full border-[1.5px] bg-card text-base font-bold tabular-nums',
                    !suyas.length && 'border-border text-muted-foreground'
                  )}
                  style={
                    suyas.length
                      ? { borderColor: c, background: `color-mix(in srgb, ${c} 24%, hsl(var(--card)))` }
                      : undefined
                  }
                >
                  {suyas.length}
                </span>
                <p className="mt-2 text-xs font-semibold sm:text-sm">{p.label}</p>
                <p className="text-xs text-muted-foreground">{p.cuando}</p>
                {suyas.length > 0 && <p className="mt-0.5 text-xs tabular-nums">{sinDecimales(suma(suyas))}</p>}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

function Retraso({ q }: { q: CuotaMorosidad }) {
  if (q.estado === 'sin_enlazar' || q.estado === 'cobrada')
    return <span className="text-muted-foreground">venció {formatDate(q.vence)}</span>
  if (q.sinCalendario) return <span className="text-muted-foreground">Sin calendario</span>
  if (q.dias == null) return <span className="text-muted-foreground">Sin fecha</span>
  return (
    <>
      <p className={cn('font-medium', q.dias > 0 && 'text-red-400')}>
        {q.dias > 0 ? enDias(q.dias) : q.dias === 0 ? 'Hoy' : `En ${enDias(-q.dias)}`}
      </p>
      <p className="text-xs text-muted-foreground">{formatDate(q.vence)}</p>
    </>
  )
}

export function InstallmentsMorosidadView() {
  const tenant = useTenant()
  const sesion = useSesion()
  const ficha = useFicha()
  const { ventas, hoy, cargando, error, cargar, anotar } = useCartera()
  const [elegida, setLista] = useState<ListaMorosidad | null>(null)
  const [revisando, setRevisando] = useState<CuotaMorosidad | null>(null)
  const [q, setQ] = useState('')
  const [ocupada, setOcupada] = useState<string | null>(null)
  const puedeMarcar = !!sesion && (sesion.isSuperAdmin || PERMISSIONS.canManagePayments(sesion.rol as AppRole))

  const cuotas = useMemo(() => cuotasDeMorosidad(ventas, hoy), [ventas, hoy])
  const buscadas = useMemo(() => {
    const nq = normalizeText(q.trim())
    if (!nq) return cuotas
    return cuotas.filter(
      ({ venta }) =>
        normalizeText(venta.contacto).includes(nq) ||
        normalizeText(venta.email ?? '').includes(nq) ||
        phoneMatches(venta.telefono, q)
    )
  }, [cuotas, q])
  // Quien puede decidir entra por lo que falta decidir; el resto, por lo que toca reclamar.
  const lista = elegida ?? (puedeMarcar && cuotas.some((c) => c.porRevisar) ? 'revisar' : 'hoy')
  const filas = buscadas.filter((c) => enLista(c, lista, hoy))
  const { visibles, restantes, mostrarMas } = useMostrarMas(filas, `${lista}${q}`)

  const marcar = async (c: CuotaMorosidad, action: 'paid' | 'delinquent' | 'unflag') => {
    if (
      action === 'paid' &&
      !window.confirm(
        `Se registrará un cobro de ${sinDecimales(c.importe)} de ${c.venta.contacto} y su comisión. ¿Ha entrado ese dinero?`
      )
    )
      return
    setOcupada(c.id)
    const r = await pedir(`/api/${tenant}/evergreen/payments/mark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ installmentId: c.id, action }),
    })
    if (!r.ok) toast.error('No se pudo actualizar la cuota', { description: r.mensaje })
    else {
      toast.success(
        { paid: 'Cuota marcada como pagada', delinquent: 'Cuota marcada como morosa', unflag: 'Marca retirada' }[action]
      )
      await cargar()
    }
    setOcupada(null)
  }

  if (error)
    return (
      <div role="alert" className="dashboard-card flex flex-wrap items-center justify-between gap-3 p-5 text-sm">
        {error}
        <Button size="sm" variant="outline" onClick={() => void cargar()}>
          Reintentar
        </Button>
      </div>
    )
  if (cargando)
    return (
      <div className="space-y-4">
        <Skeleton className="h-48 rounded-xl" />
        <Skeleton className="h-72" />
      </div>
    )

  return (
    <div className="space-y-5">
      <QueTocaHoy cuotas={cuotas} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Chips
          etiqueta="Qué cuotas"
          valor={lista}
          onCambio={setLista}
          opciones={LISTAS.map((l) => ({ ...l, n: buscadas.filter((c) => enLista(c, l.key, hoy)).length })).filter(
            (l) => !['sin_enlazar', 'revisar'].includes(l.key) || l.n > 0 || lista === l.key
          )}
        />
        <SearchBox value={q} onChange={setQ} placeholder="Cliente, email o teléfono…" className="w-full sm:w-64" />
      </div>
      {lista === 'revisar' && (
        <p className="text-sm text-muted-foreground">
          Falta decir qué ha pasado con cada una. Marcarlo no cobra a nadie.
        </p>
      )}
      {lista === 'sin_enlazar' && (
        <p className="text-sm text-muted-foreground">
          El dinero de estas cuotas ya ha entrado, pero el cobro no está enlazado a su cuota. No hay que reclamarlas.
        </p>
      )}

      <Tabla columnas={COLUMNAS} minimo="min-w-[980px]">
        {!visibles.length ? (
          <FilaVacia columnas={COLUMNAS.length}>
            {q
              ? 'Nadie con esa búsqueda.'
              : lista === 'hoy'
                ? 'Hoy no toca reclamar nada.'
                : lista === 'revisar'
                  ? 'Todo revisado.'
                  : 'Sin cuotas aquí.'}
          </FilaVacia>
        ) : (
          visibles.map((c) => {
            const v = c.venta
            const href = ficha(v.contactId)
            const debe = c.estado === 'vencida' || c.estado === 'pendiente'
            return (
              <FilaFicha key={c.id} href={href}>
                <td className="max-w-64 p-3">
                  <Persona
                    href={href}
                    nombre={v.contacto}
                    detalle={
                      c.vigilada
                        ? `${v.producto} · cuota del cliente con ${v.financiera ?? 'la financiera'}`
                        : c.sinCalendario
                          ? v.producto
                          : `${v.producto} · cuota ${c.numero}`
                    }
                  />
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  <p className="font-semibold">{sinDecimales(debe ? c.falta : c.importe)}</p>
                  {debe && c.falta < c.importe && (
                    <p className="text-xs text-muted-foreground">de {sinDecimales(c.importe)}</p>
                  )}
                </td>
                <td className="whitespace-nowrap p-3">
                  <Retraso q={c} />
                </td>
                <td className="p-3">
                  <div className="flex flex-wrap gap-1.5">
                    {c.vigilada ? (
                      <Estado tono="gris">Solo control</Estado>
                    ) : c.estado === 'sin_enlazar' ? (
                      <Estado tono="verde">Pagada, falta enlazar</Estado>
                    ) : c.estado === 'cobrada' ? (
                      <Estado tono="verde">Cobrada</Estado>
                    ) : v.revision &&
                      !c.porRevisar &&
                      (c.estado === 'vencida' || c.sinCalendario || cierraElCaso(v.revision)) ? (
                      <Estado tono={TONO_REVISION[v.revision.clave]}>{v.revision.label}</Estado>
                    ) : c.sinCalendario ? (
                      <Estado tono="ambar">Falta el calendario</Estado>
                    ) : c.paso ? (
                      <Estado tono={TONO_PASO[c.paso.key]}>{c.paso.label}</Estado>
                    ) : (
                      <Estado tono="gris">Nada todavía</Estado>
                    )}
                    {c.morosa && debe && <Estado tono="rojo">Moroso</Estado>}
                  </div>
                </td>
                <td className="max-w-56 p-3">
                  {v.ultimoIntento ? (
                    <>
                      <p className="truncate" title={v.ultimoIntento.nota}>
                        {v.ultimoIntento.nota}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {formatDate(v.ultimoIntento.cuando)} · {v.ultimoIntento.quien}
                      </p>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{debe ? 'Sin intentos' : '—'}</span>
                  )}
                </td>
                <td className="p-3 text-right">
                  {puedeMarcar && lista === 'revisar' ? (
                    <Button size="sm" variant="outline" className="whitespace-nowrap" onClick={() => setRevisando(c)}>
                      ¿Qué ha pasado?
                    </Button>
                  ) : (
                    debe && puedeMarcar && <RegistrarIntento ventaId={v.id} onGuardado={(i) => anotar(v.id, i)} />
                  )}
                </td>
                <td className="w-12 p-3 text-right">
                  <MenuFila
                    etiqueta={`Más opciones de ${v.contacto}`}
                    acciones={[
                      href ? { texto: 'Abrir ficha', href } : null,
                      href ? { texto: 'Ver la venta', href: `/${tenant}/ventas/registro/${v.id}` } : null,
                      puedeMarcar && lista !== 'revisar' && (c.estado === 'vencida' || c.sinCalendario) && !c.vigilada
                        ? { texto: '¿Qué ha pasado?', onClick: () => setRevisando(c) }
                        : null,
                      puedeMarcar && debe && !c.sinCalendario
                        ? { texto: 'Marcar pagada', disabled: ocupada === c.id, onClick: () => void marcar(c, 'paid') }
                        : null,
                      puedeMarcar && debe && !c.morosa && !c.sinCalendario
                        ? {
                            texto: 'Marcar moroso',
                            disabled: ocupada === c.id,
                            onClick: () => void marcar(c, 'delinquent'),
                          }
                        : null,
                      puedeMarcar && c.morosa
                        ? { texto: 'Quitar marca', disabled: ocupada === c.id, onClick: () => void marcar(c, 'unflag') }
                        : null,
                    ]}
                  />
                </td>
              </FilaFicha>
            )
          })
        )}
      </Tabla>
      <RevisarImpago
        cuota={revisando}
        onCerrar={() => setRevisando(null)}
        onPagada={(c) => void marcar(c, 'paid')}
        onGuardado={() => void cargar()}
      />
      {restantes > 0 && (
        <Button variant="outline" size="sm" onClick={mostrarMas}>
          Mostrar más ({restantes})
        </Button>
      )}
    </div>
  )
}
