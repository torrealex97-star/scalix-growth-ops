'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Bot, CheckCircle2, FilePenLine, PauseCircle, Rocket, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { modoDeConfig, type ModoAgente } from '@/lib/conversaciones/config'
import { evaluarSalidaAutonomo, type BorradoresResumen, type Preparacion } from '@/lib/conversaciones/preparacion'
import type { EstadoAgente } from './useAgente'

const OPCIONES: {
  modo: ModoAgente
  titulo: string
  que: string
  icono: typeof Bot
}[] = [
  { modo: 'off', titulo: 'Apagado', que: 'No hace nada. Atiendes tú todos los mensajes.', icono: PauseCircle },
  {
    modo: 'borrador',
    titulo: 'Borrador',
    que: 'Escribe la respuesta y tú la apruebas con un clic antes de que salga. Empieza aquí.',
    icono: FilePenLine,
  },
  {
    modo: 'autonomo',
    titulo: 'Autónomo',
    que: 'Responde solo dentro de las reglas. Si duda, pasa la conversación a una persona.',
    icono: Rocket,
  },
]

const ESTADO_TEXTO: Record<ModoAgente, string> = {
  off: 'Apagado',
  borrador: 'Encendido · borrador',
  autonomo: 'Encendido · autónomo',
}

type Props = {
  agente: EstadoAgente
  preparacion: Preparacion
  borradores: BorradoresResumen | null
  /** Lleva a la sección que arregla el paso pendiente. */
  irAPaso: (id: string) => void
}

export default function ControlAgente({ agente, preparacion, borradores, irAPaso }: Props) {
  const [confirmarAutonomo, setConfirmarAutonomo] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  if (!agente.guardado) return null
  const modo = modoDeConfig(agente.guardado.config)
  const bloqueado = !preparacion.listo
  const salida = evaluarSalidaAutonomo(borradores)

  async function elegir(m: ModoAgente) {
    if (m === modo || agente.cambiandoModo) return
    if (m === 'autonomo') return setConfirmarAutonomo(true)
    if (await agente.cambiarModo(m)) toast.success(m === 'off' ? 'Agente apagado' : 'Agente encendido en borrador')
  }

  async function aplicarAAbiertas() {
    if (modo === 'off') return
    setAplicando(true)
    try {
      const res = await fetch(`/api/${agente.tenant}/evergreen/conversaciones/agente/aplicar-modo`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modo }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'No se pudo aplicar')
      toast.success(
        body.aplicadas === 0
          ? 'No había conversaciones abiertas con la IA apagada y con ventana de respuesta'
          : `Modo aplicado a ${body.aplicadas} conversaciones${body.parcial ? ' (hay más: repite para seguir)' : ''}`
      )
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se pudo aplicar')
    } finally {
      setAplicando(false)
    }
  }

  return (
    <section className="dashboard-card space-y-4 p-4" aria-label="Control del agente">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-foreground">Agente de IA de setting</h2>
          <p className="text-sm text-muted-foreground">
            Cualifica por mensaje directo con tu guion y pasa a una persona cuando hace falta.
          </p>
        </div>
        {/* El estado va con icono Y texto: el color nunca es la única señal. */}
        <span
          role="status"
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${
            modo === 'off'
              ? 'border-border text-muted-foreground'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
          }`}
        >
          {modo === 'off' ? (
            <PauseCircle className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
          )}
          {ESTADO_TEXTO[modo]}
        </span>
      </div>

      <div role="radiogroup" aria-label="Modo del agente" className="grid gap-2 sm:grid-cols-3">
        {OPCIONES.map(({ modo: m, titulo, que, icono: Icono }) => {
          const activa = modo === m
          // Apagar siempre se puede; encender exige la conexión hecha (si no, no habría nada que encender).
          const deshabilitada = agente.cambiandoModo || (m !== 'off' && bloqueado && !activa)
          return (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={activa}
              disabled={deshabilitada}
              onClick={() => void elegir(m)}
              className={`rounded-lg border p-3 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                activa
                  ? 'border-brand-500 bg-brand-500/10'
                  : 'border-border hover:border-brand-500/50 hover:bg-muted/40'
              }`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <Icono className="h-4 w-4" aria-hidden /> {titulo}
                {activa ? <span className="ml-auto text-2xs font-medium text-brand-400">Activo</span> : null}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">{que}</span>
            </button>
          )
        })}
      </div>

      {bloqueado && modo === 'off' && preparacion.siguiente ? (
        <p className="flex flex-wrap items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/5 p-2 text-xs text-amber-400">
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" aria-hidden />
          Para encenderlo falta: {preparacion.siguiente.titulo.toLowerCase()}.
          <Button type="button" variant="outline" size="sm" onClick={() => irAPaso(preparacion.siguiente!.id)}>
            Ir a ese paso
          </Button>
        </p>
      ) : null}

      {modo !== 'off' ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/30 p-2 text-xs text-muted-foreground">
          <span>
            Las conversaciones nuevas nacen en «{modo}». Las que ya estaban abiertas siguen con la IA apagada hasta que
            lo apliques.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={aplicando}
            onClick={() => void aplicarAAbiertas()}
          >
            {aplicando ? 'Aplicando…' : 'Aplicar a las abiertas'}
          </Button>
        </div>
      ) : null}

      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
        Reglas que ningún ajuste puede quitar: nunca da precios ni condiciones, nunca pide datos de pago, solo envía tu
        enlace de agenda, solo responde dentro de las 24 h desde el último mensaje del lead y pasa a una persona si
        duda.
      </p>

      <AlertDialog open={confirmarAutonomo} onOpenChange={setConfirmarAutonomo}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Dejar que la IA responda sola?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>
                  Los mensajes saldrán sin que los revises, hablando en nombre de tu negocio. Puedes volver a Borrador o
                  a Apagado en cualquier momento desde aquí.
                </p>
                <p className={salida.recomendable ? 'text-emerald-400' : 'text-amber-400'}>{salida.motivo}</p>
                {borradores ? (
                  <p className="text-muted-foreground">
                    Últimos 30 días: {borradores.aprobados} aprobados, {borradores.descartados} descartados.
                  </p>
                ) : null}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Seguir en borrador</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                if (await agente.cambiarModo('autonomo')) toast.success('Agente encendido en autónomo')
              }}
            >
              Activar autónomo
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
