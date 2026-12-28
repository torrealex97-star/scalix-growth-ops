'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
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
import { Button } from '@/components/ui/button'
import { cn, formatNumber } from '@/lib/utils'
import { guardarAjustes, pedir, type Conversiones } from './guardar'
import { Apartado, Aviso, Ficha, FilaInterruptor } from './piezas'

const PERMISO = [
  {
    id: 'asumir',
    titulo: 'Por API, sin depender de las cookies',
    detalle:
      'Sale desde el servidor aunque el aviso de cookies falle, se bloquee o nadie lo responda. Asegúrate de tener el permiso por otra vía, como la casilla de tu formulario (RGPD).',
  },
  {
    id: 'exigir',
    titulo: 'Solo si consta el permiso',
    detalle: 'La app aún no guarda ese permiso, así que con esta opción no se envía a nadie.',
  },
] as const

const fuera = (o?: Record<string, number>) => (o?.no_cualificado ?? 0) + (o?.sin_dato_de_cualificacion ?? 0)

/** Interruptor general, permiso y envío a mano. Manda sobre todas las plataformas. */
export function FichaEnvio({
  tenant,
  conv,
  onCambio,
}: {
  tenant: string
  conv: Conversiones
  onCambio: () => Promise<void>
}) {
  const [ocupado, setOcupado] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [resumen, setResumen] = useState<string | null>(null)
  const e = conv.estado

  const guardar = async (cambios: Record<string, string>, hecho: string) => {
    setOcupado(true)
    try {
      await guardarAjustes(tenant, cambios)
      toast.success(hecho)
      await onCambio()
    } catch (x) {
      toast.error(x instanceof Error ? x.message : 'No se ha podido guardar')
    } finally {
      setOcupado(false)
    }
  }
  const enviarAhora = async () => {
    setOcupado(true)
    setResumen(null)
    try {
      const j = await pedir<{
        activo: boolean
        enviados: number
        fallidos: number
        omitidos?: Record<string, number>
        huecos?: string[]
      }>(`/api/${tenant}/evergreen/cron/conversiones`, 'POST')
      setResumen(
        !j.activo
          ? 'El envío está apagado: no ha salido nada.'
          : `${formatNumber(j.enviados)} enviados${j.fallidos ? ` y ${formatNumber(j.fallidos)} rechazados` : ''}.${
              fuera(j.omitidos) ? ` ${formatNumber(fuera(j.omitidos))} no encajan y se quedan fuera.` : ''
            }${j.huecos?.length ? ' Alguna lectura ha fallado: lo que falte saldrá en la próxima pasada.' : ''}`
      )
      await onCambio()
    } catch (x) {
      setResumen(x instanceof Error ? x.message : 'No se ha podido enviar')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <Ficha
      titulo="Envío a tus anuncios"
      queEs="Una vez al día la app avisa a las plataformas de quién dejó sus datos, agendó, asistió o compró. Nunca repite."
    >
      <Apartado>
        <FilaInterruptor
          titulo="Enviar resultados"
          detalle="Manda sobre todo: apagado no sale nada, aunque una plataforma esté encendida."
          activo={e.emisorActivo}
          disabled={ocupado}
          onCambiar={(v) => (v ? setConfirmar(true) : void guardar({ CONVERSIONES_ACTIVAS: '0' }, 'Envío apagado'))}
        />
      </Apartado>
      <Apartado titulo="¿De qué depende el envío?">
        <div role="radiogroup" aria-label="¿De qué depende el envío?" className="space-y-2">
          {PERMISO.map((x) => {
            const activo = e.consentimiento === x.id
            return (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={activo}
                disabled={ocupado}
                onClick={() => !activo && void guardar({ CONVERSIONES_CONSENTIMIENTO: x.id }, 'Guardado')}
                className={cn(
                  'flex w-full items-start gap-3 rounded-lg border p-3 text-left transition-colors hover:bg-foreground/[0.03]',
                  activo ? 'border-brand-500' : 'border-border'
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'mt-0.5 h-4 w-4 shrink-0 rounded-full border',
                    activo ? 'border-[5px] border-brand-500' : 'border-muted-foreground'
                  )}
                />
                <span>
                  <span className="block text-sm font-medium">{x.titulo}</span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">{x.detalle}</span>
                </span>
              </button>
            )
          })}
        </div>
      </Apartado>
      <Apartado titulo="Enviar lo pendiente ahora">
        <p className="text-xs text-muted-foreground">Se hace solo cada día. Úsalo si no quieres esperar.</p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={ocupado || !e.emisorActivo}
          onClick={() => void enviarAhora()}
        >
          Enviar ahora
        </Button>
        {resumen && (
          <p role="status" className="text-sm">
            {resumen}
          </p>
        )}
        {conv.erroresDestinosExtra.map((x) => (
          <Aviso key={x}>{x}</Aviso>
        ))}
        <p>
          <Link
            href={`/${tenant}/settings/integraciones?abrir=conversiones`}
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
          >
            Añadir más de un píxel o cuenta por plataforma
          </Link>
        </p>
      </Apartado>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Otra herramienta envía ya estos avisos?</AlertDialogTitle>
            <AlertDialogDescription>
              Si GoHighLevel u otra herramienta ya manda leads, agendas o compras a Meta, TikTok o Google Ads, apágalo
              allí primero. Con las dos a la vez se cuenta doble y tus campañas se optimizan con números falsos.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Lo reviso antes</AlertDialogCancel>
            <AlertDialogAction onClick={() => void guardar({ CONVERSIONES_ACTIVAS: '1' }, 'Envío encendido')}>
              Solo envía esta app: encender
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Ficha>
  )
}
