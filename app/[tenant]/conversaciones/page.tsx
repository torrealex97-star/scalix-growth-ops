'use client'

import { type ComponentType } from 'react'
import { Bot, Filter, Inbox, LineChart, Target, Workflow } from 'lucide-react'
import { useParamUrl } from '@/lib/hooks/useParamUrl'
import { useSesion } from '@/lib/tenant-context'
import { ROLES_IA } from '@/lib/conversaciones/acciones'
import BandejaTab from './BandejaTab'
import AgenteTab from './AgenteTab'
import PildoraAgente from '@/components/conversaciones/agente/PildoraAgente'
import AnalisisTab from './AnalisisTab'
import MetricasTab from './MetricasTab'
import EmbudoTab from './EmbudoTab'
import AutomatizacionesTab from './AutomatizacionesTab'

// UNA SOLA PANTALLA para todo lo de conversaciones (antes repartido entre /conversaciones y /setting-ai):
//   · Conversaciones → todas las conversaciones guardadas (webhook de GHL + DM importados de IG y TikTok),
//                      con filtro por plataforma y estado, hilo, notas, borradores y respuestas.
//   · Agente de IA   → encender/apagar, conexión con GHL, personalidades, guion, simulador (entrenamiento), KPIs y ajustes.
//   · Automatizaciones → reglas deterministas sobre GHL: palabra clave, origen o primer mensaje.
//   · Análisis       → análisis diario de conversaciones reales: perfil sí/no, quién agenda y por qué, por setter.
//   · Métricas       → cómo se atienden los mensajes, en total y por plataforma (Instagram, TikTok…).
// La antigua pestaña «Plataformas» se retiró: duplicaba la bandeja con un snapshot aparte.
// La pestaña vive en la URL (?tab=): se puede compartir el enlace y las rutas antiguas redirigen aquí.

const PESTANAS = ['conversaciones', 'agente', 'automatizaciones', 'analisis', 'embudo', 'metricas'] as const
type Pestana = (typeof PESTANAS)[number]

const DEFINICION: Record<
  Pestana,
  { etiqueta: string; icono: ComponentType<{ className?: string }>; Vista: ComponentType }
> = {
  conversaciones: { etiqueta: 'Conversaciones', icono: Inbox, Vista: BandejaTab },
  agente: { etiqueta: 'Agente de IA', icono: Bot, Vista: AgenteTab },
  automatizaciones: { etiqueta: 'Automatizaciones', icono: Workflow, Vista: AutomatizacionesTab },
  analisis: { etiqueta: 'Análisis', icono: Target, Vista: AnalisisTab },
  embudo: { etiqueta: 'Embudo', icono: Filter, Vista: EmbudoTab },
  metricas: { etiqueta: 'Métricas', icono: LineChart, Vista: MetricasTab },
}

export default function ConversacionesPage() {
  const sesion = useSesion()
  const [tab, setTab] = useParamUrl<Pestana>('tab', 'conversaciones', PESTANAS)
  const puedeIA = !!sesion && (sesion.isSuperAdmin || (ROLES_IA as readonly string[]).includes(sesion.rol ?? ''))
  // La configuración del agente y las automatizaciones deciden qué mensajes salen en nombre del negocio: solo administración.
  const visibles = PESTANAS.filter((t) => (t !== 'agente' && t !== 'automatizaciones') || puedeIA)
  const activa: Pestana = visibles.includes(tab) ? tab : 'conversaciones'
  const { Vista } = DEFINICION[activa]

  return (
    <div className="space-y-4 p-4 lg:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-foreground">Conversaciones</h1>
          <p className="text-sm text-muted-foreground">
            Tus conversaciones de Instagram y TikTok en un solo sitio, el agente de IA que las atiende, las
            automatizaciones, el análisis diario y las métricas.
          </p>
        </div>
        {puedeIA && <PildoraAgente irAlAgente={() => setTab('agente')} />}
      </div>
      <div
        className="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label="Secciones de conversaciones"
        onKeyDown={(e) => {
          // Patrón ARIA de pestañas: flechas, Inicio y Fin mueven la selección (antes solo se llegaba con Tab).
          const i = visibles.indexOf(activa)
          const destino =
            e.key === 'ArrowRight'
              ? visibles[(i + 1) % visibles.length]
              : e.key === 'ArrowLeft'
                ? visibles[(i - 1 + visibles.length) % visibles.length]
                : e.key === 'Home'
                  ? visibles[0]
                  : e.key === 'End'
                    ? visibles[visibles.length - 1]
                    : null
          if (!destino) return
          e.preventDefault()
          setTab(destino)
          document.getElementById(`conv-tab-${destino}`)?.focus()
        }}
      >
        {visibles.map((t) => {
          const { etiqueta, icono: Icono } = DEFINICION[t]
          return (
            <button
              key={t}
              id={`conv-tab-${t}`}
              type="button"
              role="tab"
              aria-selected={activa === t}
              aria-controls="conv-panel"
              tabIndex={activa === t ? 0 : -1}
              onClick={() => setTab(t)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold sm:min-h-0 ${
                activa === t
                  ? 'border-brand-700 bg-brand-700 text-white'
                  : 'border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icono className="h-3.5 w-3.5" aria-hidden /> {etiqueta}
            </button>
          )
        })}
      </div>
      <div id="conv-panel" role="tabpanel" aria-labelledby={`conv-tab-${activa}`}>
        <Vista />
      </div>
    </div>
  )
}
