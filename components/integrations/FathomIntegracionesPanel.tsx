'use client'

import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, CheckCircle2, KeyRound, Loader2, RefreshCw, Unplug, Users, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type FilaConexion = {
  userId: string
  nombre: string
  rol: string | null
  rolLabel: string
  conectada: boolean
  status: 'conectada' | 'error' | null
  ultimaSync: string | null
  ultimoError: string | null
  reunionesVistas: number
}

type CoberturaMes = {
  mes: string
  total: number
  pasadas: number
  conFathom: number
  conGrabacion: number
  conTranscripcion: number
  asistieron: number
  noAsistieron: number
  canceladas: number
  sinResolver: number
  coberturaPct: number
  coberturaBaja: boolean
}

type Cobertura = {
  meses: CoberturaMes[]
  total: Omit<CoberturaMes, 'mes'>
  umbral: number
}

const fecha = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '—'
const numero = (n: number) => new Intl.NumberFormat('es-ES').format(n)

/**
 * Panel de Fathom dentro de Integraciones: todas las conexiones personales (con estado visible para
 * el admin) y la cobertura mensual antes de fiarse de Fathom para marcar asistencia.
 */
export function FathomIntegracionesPanel({ tenant }: { tenant: string }) {
  const [filas, setFilas] = useState<FilaConexion[]>([])
  const [cobertura, setCobertura] = useState<Cobertura | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [editando, setEditando] = useState<string | null>(null)
  const [clave, setClave] = useState('')
  const [guardando, setGuardando] = useState<string | null>(null)
  const base = `/api/${tenant}/evergreen/settings/integraciones/fathom-personal`

  const cargar = useCallback(async () => {
    setCargando(true)
    try {
      const res = await fetch(base, { cache: 'no-store' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'No se pudieron leer las conexiones de Fathom')
      setFilas(Array.isArray(j.filas) ? j.filas : [])
      setCobertura(j.cobertura ?? null)
      setError(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudieron leer las conexiones de Fathom')
    } finally {
      setCargando(false)
    }
  }, [base])

  useEffect(() => {
    void cargar()
  }, [cargar])

  async function conectar(userId: string) {
    setGuardando(userId)
    try {
      const res = await fetch(base, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, apiKey: clave }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'No se pudo conectar Fathom')
      setEditando(null)
      setClave('')
      if (Array.isArray(j.filas)) setFilas(j.filas)
      if (j.cobertura !== undefined) setCobertura(j.cobertura)
      toast.success('Conexión de Fathom guardada')
      await cargar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo conectar Fathom')
    } finally {
      setGuardando(null)
    }
  }

  async function desconectar(fila: FilaConexion) {
    if (!window.confirm(`¿Desconectar el Fathom de ${fila.nombre}? Se conservarán las reuniones ya importadas.`)) return
    setGuardando(fila.userId)
    try {
      const res = await fetch(`${base}?userId=${encodeURIComponent(fila.userId)}`, { method: 'DELETE' })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(j.error || 'No se pudo desconectar Fathom')
      toast.success('Conexión de Fathom eliminada')
      await cargar()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo desconectar Fathom')
    } finally {
      setGuardando(null)
    }
  }

  const conectadas = filas.filter((f) => f.status === 'conectada').length
  const faltan = filas.filter((f) => f.status === null).length

  return (
    <div className="my-5 space-y-5">
      <section className="space-y-3 rounded-lg border border-border p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Users className="h-4 w-4" aria-hidden />
          <h3 className="text-sm font-semibold">Cuentas personales de Fathom</h3>
          <span className="text-muted-foreground ml-auto text-xs">
            {conectadas} de {filas.length} conectadas
          </span>
        </div>
        <p className="text-muted-foreground text-xs leading-relaxed">
          Cada conexión personal solo empareja sus reuniones con citas cuyo closer sea esa persona. La clave se guarda
          cifrada y no vuelve a mostrarse.
        </p>
        {faltan > 0 ? (
          <p className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs text-amber-400">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            Faltan {faltan} conexiones personales. Conecta la clave de cada closer para que sus reuniones entren a sus
            citas.
          </p>
        ) : null}
        {error ? (
          <p className="rounded-md border border-red-500/30 bg-red-500/10 p-2.5 text-xs text-red-400">{error}</p>
        ) : null}
        {cargando && filas.length === 0 ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> Cargando conexiones…
          </p>
        ) : null}

        <ul className="space-y-2">
          {filas.map((fila) => {
            const abierto = editando === fila.userId
            const ocupado = guardando === fila.userId
            return (
              <li key={fila.userId} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{fila.nombre}</p>
                    <p className="text-muted-foreground text-xs">{fila.rolLabel}</p>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium ${
                      fila.status === 'conectada'
                        ? 'text-emerald-400'
                        : fila.status === 'error'
                          ? 'text-red-400'
                          : 'text-muted-foreground'
                    }`}
                  >
                    {fila.status === 'conectada' ? (
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                    ) : fila.status === 'error' ? (
                      <XCircle className="h-3.5 w-3.5" aria-hidden />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
                    )}
                    {fila.status === 'conectada' ? 'Conectada' : fila.status === 'error' ? 'Error' : 'Sin conexión'}
                  </span>
                </div>
                {fila.status !== null ? (
                  <dl className="text-muted-foreground grid grid-cols-2 gap-1 text-xs sm:grid-cols-3">
                    <div>
                      <dt>Última sync</dt>
                      <dd className="text-foreground">{fecha(fila.ultimaSync)}</dd>
                    </div>
                    <div>
                      <dt>Reuniones</dt>
                      <dd className="text-foreground">{numero(fila.reunionesVistas)}</dd>
                    </div>
                    {fila.ultimoError ? (
                      <div className="col-span-2 sm:col-span-1">
                        <dt>Último error</dt>
                        <dd className="text-red-400">{fila.ultimoError}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    onClick={() => {
                      setEditando(abierto ? null : fila.userId)
                      setClave('')
                    }}
                  >
                    <KeyRound className="h-3.5 w-3.5" aria-hidden />
                    {fila.status === null ? 'Conectar' : 'Cambiar clave'}
                  </Button>
                  {fila.status !== null ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-muted-foreground gap-1.5"
                      disabled={ocupado}
                      onClick={() => void desconectar(fila)}
                    >
                      <Unplug className="h-3.5 w-3.5" aria-hidden />
                      Desconectar
                    </Button>
                  ) : null}
                  {ocupado && !abierto ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                </div>
                {abierto ? (
                  <div className="space-y-2 rounded-md border border-border bg-muted/20 p-3">
                    <Label htmlFor={`fathom-clave-${fila.userId}`} className="text-xs">
                      Clave API de Fathom de {fila.nombre}
                    </Label>
                    <Input
                      id={`fathom-clave-${fila.userId}`}
                      type="password"
                      autoComplete="off"
                      spellCheck={false}
                      value={clave}
                      onChange={(e) => setClave(e.target.value)}
                      placeholder="Pégala aquí (Fathom › Settings › API Access)"
                    />
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={ocupado || !clave.trim()}
                        onClick={() => void conectar(fila.userId)}
                      >
                        {ocupado ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" aria-hidden /> : null}
                        Guardar conexión
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        disabled={ocupado}
                        onClick={() => {
                          setEditando(null)
                          setClave('')
                        }}
                      >
                        Cancelar
                      </Button>
                    </div>
                  </div>
                ) : null}
              </li>
            )
          })}
        </ul>
        <Button type="button" variant="ghost" size="sm" className="gap-1.5" onClick={() => void cargar()}>
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? 'animate-spin' : ''}`} aria-hidden />
          Recargar estado
        </Button>
      </section>

      {cobertura ? (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-sm font-semibold">Cobertura de reuniones por mes</h3>
            <span className="text-muted-foreground ml-auto text-xs">
              {cobertura.total.coberturaPct}% de citas pasadas con Fathom
            </span>
          </div>
          <p className="text-muted-foreground text-xs leading-relaxed">
            Antes de usar Fathom para marcar asistencia: solo se marca «asistió» cuando hay una reunión emparejada; la
            falta de reunión nunca crea «no asistió». Los meses marcados en ámbar tienen cobertura menor al{' '}
            {cobertura.umbral}%.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="text-muted-foreground border-b border-border">
                <tr>
                  <th className="py-1.5 pr-2 font-medium">Mes</th>
                  <th className="py-1.5 pr-2 font-medium">Citas pasadas</th>
                  <th className="py-1.5 pr-2 font-medium">Con Fathom</th>
                  <th className="py-1.5 pr-2 font-medium">Cobertura</th>
                  <th className="py-1.5 pr-2 font-medium">Grabación</th>
                  <th className="py-1.5 pr-2 font-medium">Transcripción</th>
                  <th className="py-1.5 pr-2 font-medium">Asistió</th>
                  <th className="py-1.5 pr-2 font-medium">No asistió</th>
                  <th className="py-1.5 font-medium">Sin resolver</th>
                </tr>
              </thead>
              <tbody>
                {cobertura.meses.map((m) => (
                  <tr key={m.mes} className={`border-b border-border/50 ${m.coberturaBaja ? 'bg-amber-500/5' : ''}`}>
                    <td className="py-1.5 pr-2 font-medium">{m.mes}</td>
                    <td className="py-1.5 pr-2">{numero(m.pasadas)}</td>
                    <td className="py-1.5 pr-2">{numero(m.conFathom)}</td>
                    <td className={`py-1.5 pr-2 ${m.coberturaBaja ? 'text-amber-400' : ''}`}>{m.coberturaPct}%</td>
                    <td className="py-1.5 pr-2">{numero(m.conGrabacion)}</td>
                    <td className="py-1.5 pr-2">{numero(m.conTranscripcion)}</td>
                    <td className="py-1.5 pr-2">{numero(m.asistieron)}</td>
                    <td className="py-1.5 pr-2">{numero(m.noAsistieron)}</td>
                    <td className="py-1.5">{numero(m.sinResolver)}</td>
                  </tr>
                ))}
                <tr className="font-medium">
                  <td className="py-1.5 pr-2">Total</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.pasadas)}</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.conFathom)}</td>
                  <td className="py-1.5 pr-2">{cobertura.total.coberturaPct}%</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.conGrabacion)}</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.conTranscripcion)}</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.asistieron)}</td>
                  <td className="py-1.5 pr-2">{numero(cobertura.total.noAsistieron)}</td>
                  <td className="py-1.5">{numero(cobertura.total.sinResolver)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      ) : !cargando ? (
        <p className="text-muted-foreground text-xs">No se pudo calcular la cobertura mensual de Fathom.</p>
      ) : null}
    </div>
  )
}
