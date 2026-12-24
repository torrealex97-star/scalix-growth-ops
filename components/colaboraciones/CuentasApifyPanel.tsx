'use client'

import { useState } from 'react'
import Link from 'next/link'
import { CircleAlert, KeyRound, Loader2, Pause, Play, Plus, RefreshCw, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'
import type { CuentaApifyPublica } from '@/lib/colaboraciones/apify-cuentas'

type Props = {
  tenant: string
  open: boolean
  onOpenChange: (open: boolean) => void
  cuentas: CuentaApifyPublica[]
  onChanged: () => Promise<void>
}

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

function fechaCorta(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('es-ES', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
}

export function CuentasApifyPanel({ tenant, open, onOpenChange, cuentas, onChanged }: Props) {
  const [etiqueta, setEtiqueta] = useState('')
  const [titular, setTitular] = useState('')
  const [token, setToken] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [ocupadaId, setOcupadaId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const activas = cuentas.filter((c) => c.estado === 'activa' && !c.indescifrable && !c.legacy).length
  const legacy = cuentas.find((c) => c.legacy) ?? null
  const propias = cuentas.filter((c) => !c.legacy)

  const conectar = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    if (!etiqueta.trim()) {
      setError('Pon una etiqueta a la cuenta')
      return
    }
    if (token.trim().length < 10) {
      setError('Pega el API Token de Apify')
      return
    }
    setEnviando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/apify-cuentas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ etiqueta, titular, token }),
      })
      const payload = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      toast.success('Cuenta de Apify conectada')
      setEtiqueta('')
      setTitular('')
      setToken('')
      await onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo conectar la cuenta')
    } finally {
      setEnviando(false)
    }
  }

  const accion = async (id: string, tipo: 'probar' | 'pausar' | 'activar') => {
    setOcupadaId(id)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/apify-cuentas`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, accion: tipo }),
      })
      const payload = (await res.json().catch(() => null)) as {
        error?: string
        probeOk?: boolean
        message?: string
      } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      if (tipo === 'probar') {
        if (payload?.probeOk) toast.success(payload.message || 'Token válido')
        else toast.error(payload?.message || 'Apify rechazó el token')
      } else {
        toast.success(payload?.message || 'Cuenta actualizada')
      }
      await onChanged()
    } catch (err) {
      toast.error('No se pudo actualizar la cuenta', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setOcupadaId(null)
    }
  }

  const quitar = async (cuenta: CuentaApifyPublica) => {
    if (!cuenta.id) return
    if (!window.confirm(`¿Quitar la cuenta «${cuenta.etiqueta}»? Las búsquedas en curso no se cancelan.`)) return
    setOcupadaId(cuenta.id)
    try {
      const res = await fetch(
        `/api/${tenant}/evergreen/colaboraciones/apify-cuentas?id=${encodeURIComponent(cuenta.id)}`,
        {
          method: 'DELETE',
        }
      )
      const payload = (await res.json().catch(() => null)) as { error?: string } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      toast.success('Cuenta quitada')
      await onChanged()
    } catch (err) {
      toast.error('No se pudo quitar la cuenta', { description: err instanceof Error ? err.message : String(err) })
    } finally {
      setOcupadaId(null)
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="right" className="w-full overflow-y-auto p-0 sm:max-w-xl">
        <div className="space-y-6 p-5 sm:p-6">
          <SheetHeader className="pr-8">
            <SheetTitle className="flex items-center gap-2 text-xl">
              <KeyRound className="h-5 w-5 text-brand-400" aria-hidden="true" />
              Cuentas de Apify
            </SheetTitle>
            <SheetDescription>
              Conecta una cuenta por empleado o equipo, tenga plan gratuito o de pago. Las búsquedas usan la cuenta
              activa con menos uso reciente y, si una falla o agota créditos, prueban con la siguiente.
            </SheetDescription>
          </SheetHeader>

          <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="apify-lista">
            <div className="flex items-center justify-between gap-2">
              <h3 id="apify-lista" className="text-sm font-semibold text-foreground">
                Conectadas ({propias.length})
              </h3>
              <span className="text-2xs text-muted-foreground">{activas} activa(s)</span>
            </div>

            {propias.length === 0 && !legacy && (
              <p className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                Aún no hay cuentas de Apify conectadas. Añade la primera abajo.
              </p>
            )}

            {propias.length === 0 && legacy && (
              <div className="rounded-lg border border-border bg-muted/20 p-3 text-xs">
                <p className="font-medium text-foreground">Se está usando el token de Configuración → Integraciones.</p>
                <p className="mt-1 text-muted-foreground">
                  Si conectas una cuenta aquí, las búsquedas usarán las cuentas de esta lista.
                </p>
              </div>
            )}

            <ul className="space-y-2">
              {propias.map((cuenta) => {
                const ocupada = ocupadaId === cuenta.id
                return (
                  <li key={cuenta.id} className="rounded-lg border border-border p-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-foreground">{cuenta.etiqueta}</p>
                        <p className="mt-0.5 text-2xs text-muted-foreground">
                          {cuenta.titular ? `${cuenta.titular} · ` : ''}
                          {cuenta.username ? `@${cuenta.username}` : 'Cuenta de Apify'}
                        </p>
                        <p className="mt-0.5 text-2xs text-muted-foreground">
                          Último uso: {fechaCorta(cuenta.ultimoUsoAt)}
                        </p>
                      </div>
                      <span
                        className={`rounded-full border px-2 py-0.5 text-2xs font-medium ${
                          cuenta.indescifrable
                            ? 'border-rose-500/40 bg-rose-500/10 text-rose-300'
                            : cuenta.estado === 'activa'
                              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                              : 'border-border bg-muted/30 text-muted-foreground'
                        }`}
                      >
                        {cuenta.indescifrable ? 'No legible' : cuenta.estado === 'activa' ? 'Activa' : 'Pausada'}
                      </span>
                    </div>

                    {(cuenta.indescifrable || cuenta.ultimoError) && (
                      <p className="mt-2 flex items-start gap-1.5 text-2xs text-rose-300">
                        <CircleAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>
                          {cuenta.indescifrable
                            ? 'El token guardado no se puede descifrar con la clave actual. Quita la cuenta y vuelve a conectarla.'
                            : `Último error (${fechaCorta(cuenta.ultimoErrorAt)}): ${cuenta.ultimoError}`}
                        </span>
                      </p>
                    )}

                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={ocupada}
                        onClick={() => void accion(cuenta.id as string, 'probar')}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-2xs font-medium text-foreground hover:bg-muted/40 disabled:opacity-50"
                      >
                        {ocupada ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : (
                          <RefreshCw className="h-3 w-3" aria-hidden="true" />
                        )}
                        Probar
                      </button>
                      {cuenta.estado === 'activa' ? (
                        <button
                          type="button"
                          disabled={ocupada}
                          onClick={() => void accion(cuenta.id as string, 'pausar')}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-2xs font-medium text-muted-foreground hover:text-foreground disabled:opacity-50"
                        >
                          <Pause className="h-3 w-3" aria-hidden="true" />
                          Pausar
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={ocupada}
                          onClick={() => void accion(cuenta.id as string, 'activar')}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-brand-500/40 bg-brand-500/10 px-2.5 py-1.5 text-2xs font-medium text-brand-300 hover:bg-brand-500/20 disabled:opacity-50"
                        >
                          <Play className="h-3 w-3" aria-hidden="true" />
                          Activar
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={ocupada}
                        onClick={() => void quitar(cuenta)}
                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-2xs font-medium text-rose-300 hover:bg-rose-500/10 disabled:opacity-50"
                      >
                        <Trash2 className="h-3 w-3" aria-hidden="true" />
                        Quitar
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>

            {propias.length > 0 && legacy && (
              <p className="text-2xs text-muted-foreground">
                El token de Configuración → Integraciones queda como reserva si quitas todas las cuentas de esta lista.
              </p>
            )}
            <Link
              href={`/${tenant}/settings/integraciones`}
              className="inline-flex text-2xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Abrir Configuración → Integraciones
            </Link>
          </section>

          <section className="space-y-3 rounded-lg border border-border p-4" aria-labelledby="apify-nueva">
            <h3 id="apify-nueva" className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Plus className="h-4 w-4 text-brand-400" aria-hidden="true" />
              Conectar otra cuenta
            </h3>
            <form onSubmit={conectar} className="space-y-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">Etiqueta</span>
                  <input
                    value={etiqueta}
                    onChange={(e) => setEtiqueta(e.target.value)}
                    placeholder="Ej.: Cuenta de Ana (gratis)"
                    maxLength={80}
                    className={inputClass}
                    required
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-foreground">Empleado o titular (opcional)</span>
                  <input
                    value={titular}
                    onChange={(e) => setTitular(e.target.value)}
                    placeholder="Ej.: Ana"
                    maxLength={120}
                    className={inputClass}
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1.5">
                <span className="text-xs font-medium text-foreground">API Token de Apify</span>
                <input
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="apify_api_…"
                  autoComplete="off"
                  spellCheck={false}
                  className={inputClass}
                  required
                />
                <span className="text-2xs text-muted-foreground">
                  Se prueba contra Apify antes de guardar. Queda cifrado y nunca se vuelve a mostrar.
                </span>
              </label>
              {error && (
                <p role="alert" className="text-sm text-rose-300">
                  {error}
                </p>
              )}
              <button
                type="submit"
                disabled={enviando}
                className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 disabled:opacity-50"
              >
                {enviando ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Plus className="h-4 w-4" aria-hidden="true" />
                )}
                Probar y conectar
              </button>
            </form>
          </section>
        </div>
      </SheetContent>
    </Sheet>
  )
}
