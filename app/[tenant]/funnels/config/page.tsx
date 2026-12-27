'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { AlertTriangle, ArrowDown, ArrowLeft, ArrowUp, Info, Loader2, RotateCcw, Save, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { useTenant } from '@/lib/tenant-context'

type Fuente = 'meta' | 'vsl' | 'vsl_app' | 'crm' | 'ga4' | 'clarity'
type CatalogStage = {
  key: string
  id: string
  label: string
  source: Fuente
  counts: 'personas' | 'eventos'
  sop?: string
}
type FamilyCfg = { stages?: string[]; campaigns?: string[]; vslVideoId?: string | null }
type Config = Record<string, FamilyCfg>
type Family = { key: string; label: string; description: string; defaults: string[] }
type Payload = {
  canManage: boolean
  config: Config
  catalog: CatalogStage[]
  families: Family[]
  campaigns: { id: string; name: string }[]
  campaignsError: string | null
  vslVideos: { id: string; name: string }[]
  vslVideosError: string | null
}

const FUENTES: { key: Fuente; label: string; nota: string }[] = [
  { key: 'meta', label: 'Meta Ads', nota: 'Impresiones, clics y alcance de las campañas.' },
  { key: 'vsl', label: 'Píxel de tus páginas', nota: 'Eventos de tu landing (requiere mapeo de eventos).' },
  { key: 'vsl_app', label: 'VSL de la propia app', nota: 'Sesiones de los vídeos VSL alojados en la app.' },
  { key: 'crm', label: 'CRM de la app', nota: 'Contactos, citas y ventas de la propia base.' },
  { key: 'ga4', label: 'Google Analytics 4', nota: 'Sesiones de tu web.' },
]

export default function FunnelsConfigPage() {
  const tenant = useTenant()
  const [data, setData] = useState<Payload | null>(null)
  const [config, setConfig] = useState<Config>({})
  const [family, setFamily] = useState<string>('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/funnels/config`)
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo leer la configuración')
      const p = j as Payload
      setData(p)
      setConfig(p.config ?? {})
      setFamily((current) => current || p.families[0]?.key || '')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [tenant])

  useEffect(() => {
    void load()
  }, [load])

  const fam = useMemo(() => data?.families.find((f) => f.key === family) ?? null, [data, family])
  const cfg = fam ? (config[fam.key] ?? {}) : {}
  const stages = cfg.stages && cfg.stages.length > 0 ? cfg.stages : (fam?.defaults ?? [])
  const campaigns = cfg.campaigns ?? []
  const vslVideoId = cfg.vslVideoId ?? ''
  const usados = new Set(stages)
  const idsUsados = new Set(stages.map((k) => data?.catalog.find((c) => c.key === k)?.id).filter(Boolean))

  const porFuente = useMemo(() => {
    const out = new Map<Fuente, CatalogStage[]>()
    for (const s of data?.catalog ?? []) {
      const arr = out.get(s.source) ?? []
      arr.push(s)
      out.set(s.source, arr)
    }
    return out
  }, [data])

  function updateFamily(next: FamilyCfg) {
    if (!fam) return
    setSaved(false)
    setConfig((prev) => ({ ...prev, [fam.key]: next }))
  }

  function toggleStage(key: string, on: boolean) {
    if (on) {
      const id = data?.catalog.find((c) => c.key === key)?.id
      if (!id || idsUsados.has(id)) return
    }
    const next = on ? (stages.includes(key) ? stages : [...stages, key]) : stages.filter((k) => k !== key)
    updateFamily({ ...cfg, stages: next })
  }

  function mover(key: string, dir: -1 | 1) {
    const i = stages.indexOf(key)
    const j = i + dir
    if (i < 0 || j < 0 || j >= stages.length) return
    const next = [...stages]
    ;[next[i], next[j]] = [next[j], next[i]]
    updateFamily({ ...cfg, stages: next })
  }

  function toggleCampaign(id: string, on: boolean) {
    const next = on ? (campaigns.includes(id) ? campaigns : [...campaigns, id]) : campaigns.filter((c) => c !== id)
    updateFamily({ ...cfg, campaigns: next })
  }

  function restaurar() {
    if (!fam) return
    updateFamily({ stages: fam.defaults, campaigns: [], vslVideoId: null })
  }

  async function save() {
    setSaving(true)
    setError(null)
    setSaved(false)
    try {
      const r = await fetch(`/api/${tenant}/evergreen/funnels/config`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config }),
      })
      const j = await r.json()
      if (!r.ok) throw new Error(j.error || 'No se pudo guardar')
      setSaved(true)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Error de conexión')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <Link
          href={`/${tenant}/funnels`}
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Volver a Funnels
        </Link>
        <h1 className="text-2xl font-bold text-foreground">Configurar funnel</h1>
        <p className="text-sm text-muted-foreground">
          Elige qué pasos se miden, de qué fuente sale cada uno, qué vídeo VSL de la app y qué campañas entran. Los
          pasos de partida salen de los SOPs; si no cambias nada, el funnel mide lo de siempre.
        </p>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando configuración…
        </div>
      ) : error && !data ? (
        <div className="flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-400">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> {error}
        </div>
      ) : !data ? null : !data.canManage ? (
        <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-amber-400">
          <Info className="mt-0.5 h-4 w-4 shrink-0" /> Solo admin o dirección pueden cambiar la configuración de los
          funnels.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-1 rounded-lg bg-muted p-1">
            {data.families.map((f) => (
              <button
                key={f.key}
                onClick={() => {
                  setFamily(f.key)
                  setSaved(false)
                }}
                className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                  family === f.key ? 'bg-card text-foreground shadow' : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {fam && (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <p className="max-w-2xl text-sm text-muted-foreground">{fam.description}</p>
                <Button variant="outline" size="sm" onClick={restaurar}>
                  <RotateCcw className="mr-1.5 h-4 w-4" /> Pasos de los SOPs
                </Button>
              </div>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="text-sm font-semibold text-foreground">Pasos del funnel, en orden</h2>
                {stages.length === 0 ? (
                  <p className="mt-2 text-sm text-muted-foreground">Marca al menos un paso.</p>
                ) : (
                  <ol className="mt-3 space-y-2">
                    {stages.map((key, i) => {
                      const s = data.catalog.find((c) => c.key === key)
                      if (!s) return null
                      return (
                        <li
                          key={key}
                          className="flex items-center gap-3 rounded-lg border border-border/60 px-3 py-2 text-sm"
                        >
                          <span className="w-5 text-right text-xs tabular-nums text-muted-foreground">{i + 1}</span>
                          <span className="flex-1 text-foreground">
                            {s.label}
                            <span className="ml-2 text-xs text-muted-foreground">
                              {FUENTES.find((f) => f.key === s.source)?.label ?? s.source}
                            </span>
                          </span>
                          <button
                            type="button"
                            aria-label={`Subir ${s.label}`}
                            disabled={i === 0}
                            onClick={() => mover(key, -1)}
                            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowUp className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Bajar ${s.label}`}
                            disabled={i === stages.length - 1}
                            onClick={() => mover(key, 1)}
                            className="rounded p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                          >
                            <ArrowDown className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            aria-label={`Quitar ${s.label}`}
                            onClick={() => toggleStage(key, false)}
                            className="rounded p-1 text-muted-foreground hover:text-red-400"
                          >
                            <X className="h-4 w-4" />
                          </button>
                        </li>
                      )
                    })}
                  </ol>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="text-sm font-semibold text-foreground">Añadir pasos por fuente de datos</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Cada paso cuenta lo que dice su fuente. No se inventan métricas: los pasos disponibles son los que la
                  app sabe leer.
                </p>
                <div className="mt-4 grid gap-5 md:grid-cols-2">
                  {FUENTES.map((f) => {
                    const items = porFuente.get(f.key) ?? []
                    if (items.length === 0) return null
                    return (
                      <div key={f.key}>
                        <h3 className="text-sm font-medium text-foreground">{f.label}</h3>
                        <p className="text-xs text-muted-foreground">{f.nota}</p>
                        <div className="mt-2 space-y-2">
                          {items.map((s) => (
                            <label key={s.key} className="flex cursor-pointer items-start gap-2 text-sm">
                              <Checkbox
                                checked={usados.has(s.key)}
                                disabled={!usados.has(s.key) && idsUsados.has(s.id)}
                                onCheckedChange={(v) => toggleStage(s.key, !!v)}
                              />
                              <span>
                                <span className="text-foreground">{s.label}</span>
                                {s.sop && <span className="block text-xs text-muted-foreground">{s.sop}</span>}
                              </span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="text-sm font-semibold text-foreground">VSL de la propia app</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Vídeo que usan los pasos «Reproducciones del VSL de la app» y «Sesiones VSL con email».
                </p>
                {data.vslVideosError && (
                  <p className="mt-2 text-xs text-amber-400">No se pudieron leer los vídeos: {data.vslVideosError}</p>
                )}
                <select
                  className="mt-3 h-9 w-full max-w-md rounded-lg border border-border bg-background px-2 text-sm text-foreground"
                  value={vslVideoId}
                  onChange={(e) => updateFamily({ ...cfg, vslVideoId: e.target.value || null })}
                >
                  <option value="">Todos los vídeos VSL</option>
                  {data.vslVideos.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                {vslVideoId && !data.vslVideos.some((v) => v.id === vslVideoId) && (
                  <p className="mt-2 text-xs text-amber-400">
                    El vídeo guardado ya no existe en la lista: elige otro o vuelve a «Todos».
                  </p>
                )}
              </section>

              <section className="rounded-xl border border-border bg-card p-4">
                <h2 className="text-sm font-semibold text-foreground">Campañas específicas</h2>
                <p className="mt-1 text-xs text-muted-foreground">
                  Sin marcar ninguna entran todas las campañas. Al marcar, los pasos de Meta Ads y del CRM cuentan solo
                  las personas y el gasto de esas campañas. Los pasos de píxel, GA4 y del VSL de la app no se filtran
                  por campaña.
                </p>
                {data.campaignsError && (
                  <p className="mt-2 text-xs text-amber-400">No se pudieron leer las campañas: {data.campaignsError}</p>
                )}
                {data.campaigns.length === 0 ? (
                  <p className="mt-3 text-sm text-muted-foreground">No hay campañas sincronizadas en esta subcuenta.</p>
                ) : (
                  <>
                    {campaigns.length > 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">{campaigns.length} campañas marcadas.</p>
                    )}
                    <div className="mt-2 max-h-64 space-y-2 overflow-y-auto pr-1">
                      {data.campaigns.map((c) => (
                        <label key={c.id} className="flex cursor-pointer items-center gap-2 text-sm">
                          <Checkbox
                            checked={campaigns.includes(c.id)}
                            onCheckedChange={(v) => toggleCampaign(c.id, !!v)}
                          />
                          <span className="truncate text-foreground">{c.name}</span>
                        </label>
                      ))}
                    </div>
                    {campaigns.length > 0 && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-3"
                        onClick={() => updateFamily({ ...cfg, campaigns: [] })}
                      >
                        Quitar filtro de campañas
                      </Button>
                    )}
                  </>
                )}
              </section>

              <div className="flex flex-wrap items-center justify-end gap-3">
                {saved && <span className="text-sm text-emerald-400">Configuración guardada.</span>}
                {error && <span className="text-sm text-red-400">{error}</span>}
                <Button disabled={saving || stages.length === 0} onClick={() => void save()}>
                  {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Save className="mr-1.5 h-4 w-4" />}
                  Guardar configuración
                </Button>
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}
