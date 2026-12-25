'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DateRangeCalendarPopover } from '@/components/ui/calendar-popover'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { FilaFicha, FilaVacia, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, PrimerPaso } from '@/components/marketing/graficas'
import { campoAuditado, cosaAuditada, hechoAuditado, valorAuditado } from '@/lib/auditoria/textos'
import { getCustomDateRange, inPeriod } from '@/lib/filters/period'
import { createClient } from '@/lib/supabase/client'
import { useTenantId } from '@/lib/tenant-context'
import type { AuditLog } from '@/lib/types/database'
import { tenantUsersQuery } from '@/lib/users'
import { formatDateTime } from '@/lib/utils'

const LIMITE = 500
const PAGINA = 100

/** Los campos que de verdad cambiaron; al crear o borrar, los que traían algo. */
function cambios(log: AuditLog) {
  const antes = log.old_values ?? {}
  const despues = log.new_values ?? {}
  return [...new Set([...Object.keys(antes), ...Object.keys(despues)])]
    .filter((k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(despues[k] ?? null))
    .map((k) => ({ campo: k, antes: antes[k], despues: despues[k] }))
}

export default function AuditPage() {
  const tenantId = useTenantId()
  const [logs, setLogs] = useState<AuditLog[]>([])
  const [nombres, setNombres] = useState<Map<string, string>>(new Map())
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [abierto, setAbierto] = useState<AuditLog | null>(null)
  const [cosa, setCosa] = useState('all')
  const [quien, setQuien] = useState('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [tope, setTope] = useState(PAGINA)

  const load = useCallback(
    async (signal?: AbortSignal) => {
      const sb = createClient()
      const [registro, equipo] = await Promise.all([
        sb
          .from('audit_logs')
          .select('id, created_at, actor_user_id, entity_type, entity_id, action, old_values, new_values')
          .eq('tenant_id', tenantId)
          .order('created_at', { ascending: false })
          .limit(LIMITE)
          .abortSignal(signal ?? new AbortController().signal),
        tenantUsersQuery(sb, tenantId, 'id, full_name'),
      ])
      if (signal?.aborted) return
      if (registro.data) setLogs(registro.data as AuditLog[])
      if (equipo.data)
        setNombres(
          new Map((equipo.data as unknown as { id: string; full_name: string }[]).map((u) => [u.id, u.full_name]))
        )
      setError(!!registro.error)
      setLoading(false)
    },
    [tenantId]
  )
  useEffect(() => {
    const ac = new AbortController()
    void load(ac.signal)
    return () => ac.abort()
  }, [load])

  const actor = (id: string | null) => (id ? (nombres.get(id) ?? 'Alguien que ya no está') : 'Automático')
  const cosas = useMemo(
    () => [...new Set(logs.map((l) => l.entity_type))].sort((a, b) => cosaAuditada(a).localeCompare(cosaAuditada(b))),
    [logs]
  )
  const actores = useMemo(() => [...new Set(logs.map((l) => l.actor_user_id ?? 'auto'))], [logs])
  const rango = useMemo(() => getCustomDateRange(dateFrom, dateTo), [dateFrom, dateTo])
  const filtrados = useMemo(
    () =>
      logs.filter(
        (l) =>
          (cosa === 'all' || l.entity_type === cosa) &&
          (quien === 'all' || (l.actor_user_id ?? 'auto') === quien) &&
          (!(dateFrom || dateTo) || inPeriod(l.created_at, rango))
      ),
    [logs, cosa, quien, dateFrom, dateTo, rango]
  )
  const hayFiltros = cosa !== 'all' || quien !== 'all' || !!dateFrom || !!dateTo
  const detalle = abierto ? cambios(abierto) : []

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Auditoría</h1>
        <p className="mt-1 text-sm text-muted-foreground">Quién cambió qué y cuándo</p>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se ha podido cargar el registro"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {logs.length ? 'Ves lo último que se cargó.' : 'Puede haber cambios aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-96" />
      ) : logs.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Aún no hay cambios registrados">
            Cada venta, cobro, agenda o permiso que se cambie quedará apuntado aquí.
          </PrimerPaso>
        )
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <Select value={cosa} onValueChange={setCosa}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Qué se cambió">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todo</SelectItem>
                {cosas.map((c) => (
                  <SelectItem key={c} value={c}>
                    {cosaAuditada(c)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={quien} onValueChange={setQuien}>
              <SelectTrigger className="w-full sm:w-52" aria-label="Quién lo cambió">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Cualquier persona</SelectItem>
                {actores.map((a) => (
                  <SelectItem key={a} value={a}>
                    {actor(a === 'auto' ? null : a)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <DateRangeCalendarPopover
              from={dateFrom}
              to={dateTo}
              onFromChange={setDateFrom}
              onToChange={setDateTo}
              className="w-full sm:w-72"
            />
            {hayFiltros && (
              <Button
                variant="ghost"
                onClick={() => {
                  setCosa('all')
                  setQuien('all')
                  setDateFrom('')
                  setDateTo('')
                }}
              >
                <X /> Limpiar filtros
              </Button>
            )}
          </div>

          <Tabla columnas={['Qué pasó', 'Quién', 'Qué cambió', 'Cuándo']} minimo="min-w-[760px]">
            {!filtrados.length && <FilaVacia columnas={4}>Ningún cambio coincide con los filtros.</FilaVacia>}
            {filtrados.slice(0, tope).map((l) => {
              const campos = l.action === 'create' || l.action === 'delete' ? [] : cambios(l).map((c) => c.campo)
              return (
                <FilaFicha key={l.id} href={null} onAbrir={() => setAbierto(l)}>
                  <td className="max-w-72 p-3">
                    <Persona
                      href={null}
                      onAbrir={() => setAbierto(l)}
                      nombre={cosaAuditada(l.entity_type)}
                      detalle={hechoAuditado(l.action)}
                    />
                  </td>
                  <td className="max-w-48 truncate p-3 text-muted-foreground">{actor(l.actor_user_id)}</td>
                  <td className="max-w-64 truncate p-3 text-muted-foreground">
                    {campos.slice(0, 3).map(campoAuditado).join(', ') || '—'}
                    {campos.length > 3 && ` y ${campos.length - 3} más`}
                  </td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDateTime(l.created_at)}</td>
                </FilaFicha>
              )
            })}
          </Tabla>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {logs.length >= LIMITE ? `Se muestran los ${LIMITE} cambios más recientes.` : ''}
            </p>
            {filtrados.length > tope && (
              <Button variant="outline" onClick={() => setTope((t) => t + PAGINA)}>
                Ver más
              </Button>
            )}
          </div>
        </>
      )}

      <Dialog open={!!abierto} onOpenChange={(o) => !o && setAbierto(null)}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto">
          {abierto && (
            <>
              <DialogHeader>
                <DialogTitle>
                  {cosaAuditada(abierto.entity_type)} · {hechoAuditado(abierto.action)}
                </DialogTitle>
              </DialogHeader>
              <p className="text-sm text-muted-foreground">
                {actor(abierto.actor_user_id)}, {formatDateTime(abierto.created_at)}
              </p>
              {detalle.length ? (
                <div className="overflow-x-auto rounded-lg border border-border">
                  <table className="w-full min-w-[480px] table-fixed text-left text-sm">
                    <thead>
                      <tr className="border-b border-border text-xs text-muted-foreground">
                        <th className="p-3 font-medium">Dato</th>
                        <th className="p-3 font-medium">Antes</th>
                        <th className="p-3 font-medium">Después</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detalle.map((c) => (
                        <tr key={c.campo} className="border-b border-border/50 align-top last:border-0">
                          <td className="break-words p-3">{campoAuditado(c.campo)}</td>
                          <td className="break-words p-3 text-muted-foreground">{valorAuditado(c.antes)}</td>
                          <td className="break-words p-3">{valorAuditado(c.despues)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No se guardó el detalle de este cambio.</p>
              )}
              <p className="break-all text-xs text-muted-foreground">Referencia: {abierto.entity_id}</p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}
