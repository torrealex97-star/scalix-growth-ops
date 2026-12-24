'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Loader2, Search, SlidersHorizontal } from 'lucide-react'
import {
  LIMITES_COLAB,
  PLATAFORMAS_COLAB,
  PLATAFORMA_LABEL,
  TIPOS_COLABORADOR,
  TIPO_LABEL,
  type PlataformaColab,
  type TipoColaborador,
} from '@/lib/colaboraciones/tipos'

const inputClass =
  'w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-brand-500/50'

const labelClass = 'flex flex-col gap-1.5'

export function FormularioBusqueda({
  tenant,
  configurado,
  cuentasActivas,
  onLanzada,
  onOcultar,
}: {
  tenant: string
  configurado: boolean
  cuentasActivas: number
  onLanzada: () => void
  onOcultar: () => void
}) {
  const [masFiltros, setMasFiltros] = useState(false)
  const [form, setForm] = useState({
    tipo: 'influencer' as TipoColaborador,
    plataforma: 'instagram' as PlataformaColab,
    palabrasClave: '',
    nicho: '',
    cargo: '',
    pais: '',
    ciudad: '',
    idioma: 'es',
    seguidoresMin: '',
    seguidoresMax: '',
    limite: String(LIMITES_COLAB.resultadosDefault),
  })
  const [enviando, setEnviando] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const lanzarBusqueda = async (e: React.FormEvent) => {
    e.preventDefault()
    setFormError(null)
    if (form.palabrasClave.trim().length < 2) {
      setFormError('Escribe al menos una palabra clave o tema')
      return
    }
    const min = form.seguidoresMin === '' ? null : Number(form.seguidoresMin)
    const max = form.seguidoresMax === '' ? null : Number(form.seguidoresMax)
    if (min !== null && max !== null && min > max) {
      setFormError('El mínimo de seguidores no puede superar al máximo')
      return
    }
    setEnviando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/colaboraciones/buscar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tipo: form.tipo,
          plataforma: form.plataforma,
          palabrasClave: form.palabrasClave,
          nicho: form.nicho,
          cargo: form.cargo,
          pais: form.pais,
          ciudad: form.ciudad,
          idioma: form.idioma,
          seguidoresMin: min,
          seguidoresMax: max,
          limite: Number(form.limite) || LIMITES_COLAB.resultadosDefault,
        }),
      })
      const payload = (await res.json().catch(() => null)) as { error?: string; reutilizado?: boolean } | null
      if (!res.ok || payload?.error) throw new Error(payload?.error || `HTTP ${res.status}`)
      toast.success(payload?.reutilizado ? 'Búsqueda ya en marcha' : 'Búsqueda lanzada en Apify')
      onLanzada()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'No se pudo lanzar la búsqueda')
    } finally {
      setEnviando(false)
    }
  }

  const hayAvanzados = Boolean(
    form.nicho.trim() ||
    form.cargo.trim() ||
    form.ciudad.trim() ||
    form.seguidoresMin ||
    form.seguidoresMax ||
    form.idioma !== 'es'
  )

  return (
    <section id="busqueda-colab" className="dashboard-card scroll-mt-24 p-5" aria-labelledby="busqueda-titulo">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="busqueda-titulo" className="text-sm font-semibold text-foreground">
            Nueva búsqueda
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Gasta créditos de Apify: empieza con pocos resultados.</p>
        </div>
        <button type="button" onClick={onOcultar} className="text-sm text-muted-foreground hover:text-foreground">
          Ocultar
        </button>
      </div>
      <form id="busqueda-form" onSubmit={lanzarBusqueda} className="mt-4 space-y-5">
        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Qué buscar</legend>
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Tipo de colaborador</span>
              <select
                value={form.tipo}
                onChange={(e) => setForm((f) => ({ ...f, tipo: e.target.value as TipoColaborador }))}
                className={inputClass}
              >
                {TIPOS_COLABORADOR.map((t) => (
                  <option key={t} value={t}>
                    {TIPO_LABEL[t]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-foreground">Plataforma</span>
              <select
                value={form.plataforma}
                onChange={(e) => setForm((f) => ({ ...f, plataforma: e.target.value as PlataformaColab }))}
                className={inputClass}
              >
                {PLATAFORMAS_COLAB.map((p) => (
                  <option key={p} value={p}>
                    {PLATAFORMA_LABEL[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5 md:col-span-2">
              <span className="text-xs font-medium text-foreground">Tema o palabras clave</span>
              <input
                value={form.palabrasClave}
                onChange={(e) => setForm((f) => ({ ...f, palabrasClave: e.target.value }))}
                placeholder="Ej.: bienestar femenino, nutrición, mentoría"
                className={inputClass}
                required
              />
              <span className="text-2xs text-muted-foreground">Obligatorio. Cuanto más concreto, mejor encaje.</span>
            </label>
            <label className={masFiltros ? 'flex flex-col gap-1.5 md:col-span-1 xl:col-span-2' : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Nicho</span>
              <input
                value={form.nicho}
                onChange={(e) => setForm((f) => ({ ...f, nicho: e.target.value }))}
                placeholder="Ej.: salud, fitness, finanzas"
                className={inputClass}
              />
            </label>
            <label className={masFiltros ? 'flex flex-col gap-1.5 md:col-span-1 xl:col-span-2' : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Cargo o rol</span>
              <input
                value={form.cargo}
                onChange={(e) => setForm((f) => ({ ...f, cargo: e.target.value }))}
                placeholder="Ej.: fundadora, marketing manager"
                className={inputClass}
              />
            </label>
          </div>
        </fieldset>

        <fieldset className="space-y-3">
          <legend className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            Dónde y a quién
          </legend>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className="flex flex-col gap-1.5 xl:col-span-2">
              <span className="text-xs font-medium text-foreground">País</span>
              <input
                value={form.pais}
                onChange={(e) => setForm((f) => ({ ...f, pais: e.target.value }))}
                placeholder="Ej.: España, México"
                className={inputClass}
              />
            </label>
            <label className={masFiltros ? labelClass : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Ciudad</span>
              <input
                value={form.ciudad}
                onChange={(e) => setForm((f) => ({ ...f, ciudad: e.target.value }))}
                placeholder="Ej.: Madrid"
                className={inputClass}
              />
            </label>
            <label className={masFiltros ? labelClass : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Seguidores mínimos</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={form.seguidoresMin}
                onChange={(e) => setForm((f) => ({ ...f, seguidoresMin: e.target.value }))}
                placeholder="Ej.: 5000"
                className={inputClass}
              />
            </label>
            <label className={masFiltros ? labelClass : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Seguidores máximos</span>
              <input
                type="number"
                min={0}
                inputMode="numeric"
                value={form.seguidoresMax}
                onChange={(e) => setForm((f) => ({ ...f, seguidoresMax: e.target.value }))}
                placeholder="Ej.: 100000"
                className={inputClass}
              />
            </label>
            <label className={masFiltros ? labelClass : 'hidden'}>
              <span className="text-xs font-medium text-foreground">Idioma</span>
              <input
                value={form.idioma}
                onChange={(e) => setForm((f) => ({ ...f, idioma: e.target.value }))}
                placeholder="es"
                className={inputClass}
              />
            </label>
            <label className="flex flex-col gap-1.5 xl:col-span-2">
              <span className="text-xs font-medium text-foreground">Cuántos resultados quieres</span>
              <input
                type="number"
                min={LIMITES_COLAB.resultadosMin}
                max={LIMITES_COLAB.resultadosMax}
                inputMode="numeric"
                value={form.limite}
                onChange={(e) => setForm((f) => ({ ...f, limite: e.target.value }))}
                className={inputClass}
              />
              <span className="text-2xs text-muted-foreground">
                Entre {LIMITES_COLAB.resultadosMin} y {LIMITES_COLAB.resultadosMax} por búsqueda.
              </span>
            </label>
          </div>
        </fieldset>

        <button
          type="button"
          onClick={() => setMasFiltros((v) => !v)}
          aria-expanded={masFiltros}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition hover:text-foreground"
        >
          <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
          {masFiltros
            ? 'Ocultar filtros avanzados'
            : `Más filtros (nicho, cargo, ciudad, seguidores, idioma)${hayAvanzados ? ' ·' : ''}`}
          {!masFiltros && hayAvanzados && <span className="h-1.5 w-1.5 rounded-full bg-brand-400" aria-hidden="true" />}
        </button>

        {formError && (
          <p role="alert" className="text-sm text-red-400">
            {formError}
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
          <button
            type="submit"
            disabled={enviando || !configurado}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {enviando ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-4 w-4" aria-hidden="true" />
            )}
            Lanzar búsqueda
          </button>
          <span className="max-w-xl text-xs text-muted-foreground">
            {cuentasActivas > 0
              ? `Se usará la cuenta activa con menos uso reciente (${cuentasActivas} disponible(s)). Si falla o agota créditos, se prueba con la siguiente. El resultado se añade al pipeline.`
              : 'El resultado llega de forma asíncrona y se añade al pipeline de abajo.'}
          </span>
        </div>
      </form>
    </section>
  )
}
