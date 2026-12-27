'use client'

import { useState } from 'react'
import { Loader2, Mail, MessageCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import {
  asuntoReactivacion,
  CANALES_REACTIVACION,
  construirMensajeReactivacion,
  ETIQUETAS_CANAL,
  ETIQUETAS_RESULTADO,
  PLANTILLAS_ALUMNO,
  RESULTADOS_REACTIVACION,
  type CanalReactivacion,
  type ClavePlantilla,
  type ResultadoReactivacion,
} from '@/lib/students/seguimiento'

const CLASE_INPUT =
  'min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'
const CLASE_BOTON =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:border-brand-500/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'
const CLASE_BOTON_PRIMARIO =
  'inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-primary bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-400 disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-9'

function telefonoWhatsapp(telefono: string | null): string | null {
  if (!telefono) return null
  const digitos = telefono.replace(/\D/g, '')
  return digitos.length >= 8 ? digitos : null
}

export type AlumnoParaEscribir = {
  /** `null` si aún no tiene ficha: se crea al guardar, porque el registro cuelga de ella. */
  formationId: string | null
  saleId: string
  nombre: string
  email: string | null
  telefono: string | null
  programa: string
}

/** Mensaje preparado para WhatsApp o correo y registro del contacto. No envía nada: lo envía la persona. */
export function DialogoContacto({
  tenant,
  alumno,
  plantillaInicial,
  onClose,
  onGuardado,
}: {
  tenant: string
  alumno: AlumnoParaEscribir
  plantillaInicial: ClavePlantilla
  onClose: () => void
  onGuardado: () => void
}) {
  const [canal, setCanal] = useState<CanalReactivacion>(
    telefonoWhatsapp(alumno.telefono) || !alumno.email ? 'whatsapp' : 'email'
  )
  const [plantilla, setPlantilla] = useState<ClavePlantilla>(plantillaInicial)
  const [resultado, setResultado] = useState<ResultadoReactivacion>('enviado')
  const [notas, setNotas] = useState('')
  const [guardando, setGuardando] = useState(false)
  const mensaje = construirMensajeReactivacion(plantilla, { nombre: alumno.nombre, formacion: alumno.programa })
  const asunto = asuntoReactivacion(plantilla, alumno.programa)

  const enviar = async (ruta: string, cuerpo: object) => {
    const res = await fetch(`/api/${tenant}/evergreen/students/formations/${ruta}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpo),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error || 'No se pudo registrar el contacto')
    return json
  }

  const guardar = async () => {
    setGuardando(true)
    try {
      const id = alumno.formationId ?? (await enviar('auto', { saleId: alumno.saleId })).formationId
      if (!id) throw new Error('Esta venta no admite ficha de cliente')
      await enviar(`${id}/outreach`, { channel: canal, templateKey: plantilla, outcome: resultado, notes: notas })
      toast.success('Contacto registrado')
      onGuardado()
    } catch (e) {
      toast.error((e as Error).message)
      setGuardando(false)
    }
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !guardando && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{`Escribir a ${alumno.nombre}`}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="text-xs text-muted-foreground">{alumno.programa}</div>

          <div className="space-y-1.5">
            <label htmlFor="reactivacion-plantilla" className="block text-xs font-medium text-foreground">
              Plantilla
            </label>
            <select
              id="reactivacion-plantilla"
              value={plantilla}
              onChange={(e) => setPlantilla(e.target.value as ClavePlantilla)}
              className={CLASE_INPUT}
            >
              {PLANTILLAS_ALUMNO.map((p) => (
                <option key={p.clave} value={p.clave}>
                  {p.etiqueta}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reactivacion-canal" className="block text-xs font-medium text-foreground">
              Canal
            </label>
            <select
              id="reactivacion-canal"
              value={canal}
              onChange={(e) => setCanal(e.target.value as CanalReactivacion)}
              className={CLASE_INPUT}
            >
              {CANALES_REACTIVACION.map((c) => (
                <option key={c} value={c}>
                  {ETIQUETAS_CANAL[c]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-foreground">Mensaje que se enviará</p>
            <p className="break-words rounded-md border border-border bg-muted/30 p-3 text-xs leading-relaxed text-foreground">
              {mensaje}
            </p>
            <p className="text-2xs text-muted-foreground">
              No se envía desde aquí: se abre tu correo o WhatsApp con el texto listo y después registras el resultado.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canal === 'email' ? (
              alumno.email ? (
                <a
                  href={`mailto:${alumno.email}?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensaje)}`}
                  className={CLASE_BOTON}
                >
                  <Mail className="h-3.5 w-3.5" aria-hidden="true" /> Abrir correo
                </a>
              ) : (
                <span className="text-2xs text-amber-400">El contacto no tiene email en la ficha.</span>
              )
            ) : telefonoWhatsapp(alumno.telefono) ? (
              <a
                href={`https://wa.me/${telefonoWhatsapp(alumno.telefono)}?text=${encodeURIComponent(mensaje)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={CLASE_BOTON}
              >
                <MessageCircle className="h-3.5 w-3.5" aria-hidden="true" /> Abrir WhatsApp
              </a>
            ) : (
              <span className="text-2xs text-amber-400">El contacto no tiene un teléfono válido en la ficha.</span>
            )}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reactivacion-resultado" className="block text-xs font-medium text-foreground">
              Resultado
            </label>
            <select
              id="reactivacion-resultado"
              value={resultado}
              onChange={(e) => setResultado(e.target.value as ResultadoReactivacion)}
              className={CLASE_INPUT}
            >
              {RESULTADOS_REACTIVACION.map((r) => (
                <option key={r} value={r}>
                  {ETIQUETAS_RESULTADO[r]}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reactivacion-notas" className="block text-xs font-medium text-foreground">
              Notas (opcional)
            </label>
            <Textarea
              id="reactivacion-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
              maxLength={1000}
              rows={3}
              placeholder="Qué dijo, cuándo volver a escribir..."
              className="text-base sm:text-sm"
            />
          </div>

          <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
            <button type="button" onClick={() => onClose()} disabled={guardando} className={CLASE_BOTON}>
              Cancelar
            </button>
            <button type="button" onClick={() => void guardar()} disabled={guardando} className={CLASE_BOTON_PRIMARIO}>
              {guardando && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
              Guardar contacto
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
