'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Aviso, BarraFila, Tarjeta } from '@/components/marketing/graficas'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'

// Estado y disparo manual del pipeline de IA. Existe porque los dos jobs que lo alimentan
// (análisis de llamadas e insights) no están registrados como cron: el plan de Vercel es Hobby y
// ya tiene sus crons ocupados, así que sin este panel la única forma de ejecutarlos era un curl
// con CRON_SECRET. Las rutas aceptan sesión de admin/director además del secreto, que es lo que
// usan estos botones.
type Stats = { transcripciones: number; analizadas: number; insightsNuevos: number }

export function AiEnginePanel() {
  const tenant = useTenant()
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [stats, setStats] = useState<Stats | null>(null)
  const [loading, setLoading] = useState(true)
  const [fallo, setFallo] = useState(false)
  const [running, setRunning] = useState<'calls' | 'insights' | null>(null)
  // /settings/data-health está concedida también a marketing y adscripcion, pero los dos jobs
  // exigen admin/director: sin esto, esos roles veían botones que solo podían devolver 401.
  const [canRun, setCanRun] = useState(false)

  // DOS VIAJES DE RED MENOS. Leer el propio rol era `auth.getUser()` + `from('users')` en serie, y el
  // layout acaba de hacer exactamente eso para decidir si dejar entrar aquí.
  useEffect(() => {
    setCanRun(sesion?.rol === 'admin' || sesion?.rol === 'director')
  }, [sesion])

  const load = useCallback(async () => {
    setLoading(true)
    const sb = createClient()
    const [transcripciones, analizadas, insights] = await Promise.all([
      sb
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .not('transcript', 'is', null),
      // Con transcripción Y análisis: contar cualquier ai_analysis metía en "analizadas" citas
      // sin transcripción, y entonces pendientes = transcripciones - analizadas salía mal.
      sb
        .from('appointments')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', tenantId)
        .not('transcript', 'is', null)
        .not('ai_analysis', 'is', null),
      sb.from('ai_insights').select('id', { count: 'exact', head: true }).eq('tenant_id', tenantId).eq('status', 'new'),
    ])
    // Un error de lectura no es «cero llamadas».
    const hayError = !!(transcripciones.error || analizadas.error || insights.error)
    setFallo(hayError)
    if (hayError) {
      setLoading(false)
      return
    }
    setStats({
      transcripciones: transcripciones.count ?? 0,
      analizadas: analizadas.count ?? 0,
      insightsNuevos: insights.count ?? 0,
    })
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    void load()
  }, [load])

  async function run(job: 'calls' | 'insights') {
    setRunning(job)
    const path = job === 'calls' ? 'analyze-calls' : 'ai-insights'
    try {
      // POST: el disparo manual se ejecuta solo sobre esta subcuenta. El GET de esas rutas es el
      // barrido global y exige CRON_SECRET, que el navegador no tiene ni debe tener.
      const r = await fetch(`/api/${tenant}/evergreen/cron/${path}`, { method: 'POST' })
      const j = await r.json().catch(() => ({}))
      if (!r.ok) throw new Error(j.error || 'No se ha podido lanzar')
      if (job === 'calls') {
        const restantes = typeof j.pendientes_restantes === 'number' ? j.pendientes_restantes : null
        toast.success(
          restantes && restantes > 0
            ? `Parte analizada. Quedan ${restantes}: vuelve a pulsar para seguir.`
            : 'Llamadas analizadas. No queda ninguna pendiente.'
        )
      } else {
        toast.success('Hecho. Si hay algo raro, saldrá en los avisos')
      }
      await load()
    } catch (error) {
      toast.error('No se pudo ejecutar', { description: error instanceof Error ? error.message : String(error) })
    } finally {
      setRunning(null)
    }
  }

  const pendientes = stats ? Math.max(stats.transcripciones - stats.analizadas, 0) : 0

  const total = stats?.transcripciones ?? 0
  const pct = total > 0 ? ((stats?.analizadas ?? 0) / total) * 100 : 0
  if (fallo)
    return (
      <div role="alert">
        <Aviso
          titulo="No se ha podido leer qué ha analizado la IA"
          accion={
            <Button variant="outline" onClick={() => void load()}>
              Reintentar
            </Button>
          }
        >
          El análisis diario sigue funcionando por su cuenta.
        </Aviso>
      </div>
    )
  return (
    <Tarjeta
      titulo="Llamadas que ha leído la IA"
      nota={loading ? undefined : `${formatNumber(stats?.insightsNuevos ?? 0)} avisos sin revisar`}
    >
      <ul className="mt-4">
        <BarraFila etiqueta="Analizadas" pct={pct}>
          <span className="font-medium text-foreground">{loading ? '—' : formatNumber(stats?.analizadas ?? 0)}</span> de{' '}
          {loading ? '—' : formatNumber(total)}
        </BarraFila>
      </ul>
      <p className="mt-4 text-sm text-muted-foreground">
        Se hace solo una vez al día. Con ellas el asistente responde sobre objeciones y compara closers.
      </p>
      {canRun ? (
        <div className="mt-4 flex flex-wrap gap-2">
          {pendientes > 0 && (
            <Button onClick={() => void run('calls')} disabled={running !== null}>
              {running === 'calls' && <Loader2 className="animate-spin" />}
              Analizar las {formatNumber(pendientes)} que faltan
            </Button>
          )}
          <Button variant="outline" onClick={() => void run('insights')} disabled={running !== null}>
            {running === 'insights' && <Loader2 className="animate-spin" />}
            Buscar cambios raros ahora
          </Button>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">Solo dirección puede lanzarlo a mano.</p>
      )}
    </Tarjeta>
  )
}
