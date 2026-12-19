'use client'

import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { enlaceSeguro } from '@/lib/conversaciones/config'
import { CANALES_GUION, ETIQUETA_CANAL } from '@/lib/conversaciones/redactor'
import { calcularPreparacion, type BorradoresResumen } from '@/lib/conversaciones/preparacion'
import AjustesAgente from '@/components/conversaciones/agente/AjustesAgente'
import AsistenteConexion from '@/components/conversaciones/agente/AsistenteConexion'
import ControlAgente from '@/components/conversaciones/agente/ControlAgente'
import EditorPrompt, { ejemplosInvalidos } from '@/components/conversaciones/agente/EditorPrompt'
import TiemposRespuesta from '@/components/conversaciones/agente/TiemposRespuesta'
import KpisAgente from '@/components/conversaciones/agente/KpisAgente'
import { useAgente } from '@/components/conversaciones/agente/useAgente'
import { useConexionAgente } from '@/components/conversaciones/agente/useConexionAgente'
import { useMetricasAgente } from '@/components/conversaciones/agente/useMetricasAgente'

import { useTenant } from '@/lib/tenant-context'
import {
  aplicarPersonalidad,
  PERSONALIDADES,
  personalidadActiva,
  type PersonalidadId,
} from '@/lib/conversaciones/personalidades'
import GuionEditor from './GuionEditor'
import DatosPlantilla from '@/components/conversaciones/agente/DatosPlantilla'
import EntrenamientoTab from './EntrenamientoTab'

const ANCLAS_CONEXION = ['credenciales', 'permisos', 'secreto', 'webhook']

/**
 * «Agente de IA»: un solo sitio para ver si funciona, encenderlo o apagarlo, conectarlo con GoHighLevel, editar lo que
 * dice y ver sus KPIs. Orden: si falta algo por conectar o escribir, lo pendiente va ANTES de las cifras.
 */
export default function AgenteTab() {
  const tenant = useTenant()
  const agente = useAgente()
  const { guardado, edicion, sucio } = agente
  const [entrenamientoAbierto, setEntrenamientoAbierto] = useState(false)
  const personalidadActual = edicion ? personalidadActiva(edicion.guion) : null

  function elegirPersonalidad(id: PersonalidadId) {
    if (!edicion) return
    if (
      edicion.guion.instrucciones?.trim() &&
      personalidadActual !== id &&
      !window.confirm('Esto sustituye el tono y las instrucciones del guion por esta personalidad. ¿Continuar?')
    )
      return
    agente.setGuion(aplicarPersonalidad(edicion.guion, id))
    toast.success('Personalidad aplicada. Pulsa «Guardar cambios» para usarla.')
  }

  // Mientras se espera el primer mensaje, el hook sondea cada pocos segundos (con tope de tiempo).
  const conexion = useConexionAgente()

  const metricas = useMetricasAgente(30)
  const borradores: BorradoresResumen | null = metricas.datos
    ? {
        aprobados: metricas.datos.metricas.borradores.aprobados,
        descartados: metricas.datos.metricas.borradores.descartados,
      }
    : null

  const preparacion = useMemo(
    () => (guardado ? calcularPreparacion(conexion.estado, guardado.config, guardado.guion) : null),
    [conexion.estado, guardado]
  )

  // Avisa si se intenta salir con cambios sin guardar.
  useEffect(() => {
    if (!sucio) return
    const f = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', f)
    return () => window.removeEventListener('beforeunload', f)
  }, [sucio])

  if (agente.error && !guardado)
    return (
      <p role="alert" className="flex items-center gap-2 text-sm text-destructive">
        <ShieldAlert className="h-4 w-4" aria-hidden /> {agente.error}
      </p>
    )
  if (!guardado || !edicion || !preparacion) return <Skeleton className="h-96 w-full" />

  function irAPaso(id: string) {
    const destino =
      document.getElementById(`paso-${id}`) ??
      document.getElementById(
        ANCLAS_CONEXION.includes(id) ? 'conexion-agente' : id === 'guion' ? 'prompt-agente' : 'control-agente'
      )
    destino?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  async function guardar() {
    const enlace = edicion?.guion.enlaceAgenda?.trim()
    if (enlace && !enlaceSeguro(enlace)) {
      toast.error('El enlace de agenda tiene que empezar por https://')
      return
    }
    const malCanal = CANALES_GUION.find((c) => {
      const e = edicion?.guion.canales?.[c]?.enlaceAgenda?.trim()
      return !!e && !enlaceSeguro(e)
    })
    if (malCanal) {
      toast.error(`El enlace de agenda de ${ETIQUETA_CANAL[malCanal]} tiene que empezar por https://`)
      return
    }
    const malos = edicion ? ejemplosInvalidos(edicion.guion) : 0
    if (malos > 0) {
      toast.error(
        `${malos === 1 ? 'Un ejemplo rompe' : `${malos} ejemplos rompen`} una regla dura: corrígelo en «Fases y ejemplos»`
      )
      return
    }
    await agente.guardar()
  }

  const conexionPrimero = !preparacion.listo
  const conexionUI = <AsistenteConexion preparacion={preparacion} conexion={conexion} />
  const kpis = <KpisAgente />
  const editor = <EditorPrompt agente={agente} />

  return (
    <div className="space-y-4 pb-20">
      <div id="control-agente">
        <ControlAgente agente={agente} preparacion={preparacion} borradores={borradores} irAPaso={irAPaso} />
      </div>
      {conexionPrimero ? (
        <>
          {conexionUI}
          {editor}
          {kpis}
        </>
      ) : (
        <>
          {kpis}
          {editor}
          {conexionUI}
        </>
      )}
      <section className="dashboard-card p-4" aria-label="Personalidad del bot">
        <h2 className="text-sm font-semibold text-foreground">Personalidad del bot</h2>
        <p className="text-xs text-muted-foreground">
          Elige un modo de setter. Rellena el tono y las instrucciones del guion; después puedes editarlos y guardar.
          Las reglas duras (sin precios, sin enlaces ajenos, traspaso a una persona) no cambian.
        </p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {PERSONALIDADES.map((p) => {
            const activa = personalidadActual === p.id
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => elegirPersonalidad(p.id)}
                aria-pressed={activa}
                className={`rounded-lg border p-3 text-left ${activa ? 'border-brand-500 bg-brand-500/10' : 'border-border hover:border-brand-500/50'}`}
              >
                <span className="block text-sm font-semibold text-foreground">{p.nombre}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">{p.resumen}</span>
              </button>
            )
          })}
        </div>
      </section>
      <DatosPlantilla agente={agente} />
      <GuionEditor tenant={tenant} guion={edicion.guion} />
      <section id="entrenamiento" className="dashboard-card p-4" aria-label="Simulador y entrenamiento">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Simulador y entrenamiento</h2>
            <p className="text-xs text-muted-foreground">
              Prueba el guion con un lead simulado, corrige respuestas y exporta una mejora del prompt. Guarda el guion
              antes de probar.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setEntrenamientoAbierto((v) => !v)}
            aria-expanded={entrenamientoAbierto}
          >
            {entrenamientoAbierto ? 'Cerrar simulador' : 'Abrir simulador'}
          </Button>
        </div>
        {entrenamientoAbierto ? (
          <div className="mt-3">
            <EntrenamientoTab embebido />
          </div>
        ) : null}
      </section>
      <TiemposRespuesta agente={agente} />
      <AjustesAgente agente={agente} />

      {sucio && (
        <div
          role="region"
          aria-label="Cambios sin guardar"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background/95 p-3 backdrop-blur"
        >
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
            <p className="text-sm text-foreground">Tienes cambios sin guardar.</p>
            <div className="flex gap-2">
              <Button type="button" variant="outline" size="sm" disabled={agente.guardando} onClick={agente.descartar}>
                Descartar
              </Button>
              <Button type="button" size="sm" disabled={agente.guardando} onClick={guardar}>
                {agente.guardando ? 'Guardando…' : 'Guardar cambios'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
