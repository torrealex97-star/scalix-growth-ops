'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { AlertTriangle, CheckCircle2, ChevronDown, Circle, Copy, KeyRound, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTenant } from '@/lib/tenant-context'
import type { IdPaso, Preparacion } from '@/lib/conversaciones/preparacion'
import { CAMPOS_OBLIGATORIOS, CAMPOS_RECOMENDADOS } from '@/lib/conversaciones/diagnostico-webhook'
import type { EstadoConexionAgente } from './useConexionAgente'

const PASOS_CONEXION: IdPaso[] = ['credenciales', 'permisos', 'secreto', 'webhook']
const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'

/** Secreto aleatorio de 40 caracteres hexadecimales: sin símbolos que se corten al copiar. */
function generarSecreto(): string {
  const bytes = new Uint8Array(20)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

function copiar(texto: string, ok: string) {
  navigator.clipboard
    ?.writeText(texto)
    .then(() => toast.success(ok))
    .catch(() => toast.error('No se pudo copiar: selecciónalo y cópialo a mano'))
}

async function guardarAjustes(tenant: string, updates: Record<string, string>): Promise<boolean> {
  const res = await fetch(`/api/${tenant}/evergreen/settings/integraciones`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ updates }),
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({}))
    toast.error(j.error || 'No se pudo guardar')
    return false
  }
  return true
}

type Props = { preparacion: Preparacion; conexion: EstadoConexionAgente }

/**
 * Conexión con GoHighLevel en 4 pasos. Solo se enseña abierto el primer paso pendiente; los hechos se quedan en una
 * línea. Con todo conectado se pliega en una fila «Conectado». Nada de lo que se guarda vuelve a mostrarse: solo si
 * existe.
 */
export default function AsistenteConexion({ preparacion, conexion }: Props) {
  const pasos = preparacion.pasos.filter((p) => PASOS_CONEXION.includes(p.id))
  const todoOk = pasos.every((p) => p.estado === 'ok')
  const [abierto, setAbierto] = useState<IdPaso | null>(null)
  const [revisar, setRevisar] = useState(false)
  const pendiente = pasos.find((p) => p.estado === 'pendiente')?.id ?? null
  // El paso abierto por defecto es el primero pendiente; la persona puede abrir cualquiera.
  const activo = abierto ?? pendiente

  if (todoOk && !revisar) {
    return (
      <section aria-labelledby="conexion-agente" className="dashboard-card flex flex-wrap items-center gap-3 p-4">
        <CheckCircle2 className="h-5 w-5 text-emerald-500" aria-hidden />
        <div className="min-w-0 flex-1">
          <h2 id="conexion-agente" className="text-base font-semibold text-foreground">
            Conectado con GoHighLevel
          </h2>
          <p className="text-xs text-muted-foreground">Llegan mensajes de leads a la bandeja.</p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setRevisar(true)}>
          Revisar conexión
        </Button>
      </section>
    )
  }

  return (
    <section aria-labelledby="conexion-agente" className="dashboard-card space-y-3 p-4">
      <div>
        <h2 id="conexion-agente" className="text-base font-semibold text-foreground">
          Conectar con GoHighLevel
        </h2>
        <p className="text-xs text-muted-foreground">
          {todoOk ? 'Todo conectado.' : 'Cuatro pasos. Te decimos cuál toca y qué hacer en cada uno.'}
        </p>
      </div>
      <ol className="space-y-2">
        {pasos.map((p, i) => {
          const ok = p.estado === 'ok'
          const abiertoAhora = activo === p.id
          return (
            <li key={p.id} id={`paso-${p.id}`} className="rounded-lg border border-border bg-card">
              <button
                type="button"
                aria-expanded={abiertoAhora}
                onClick={() => setAbierto(abiertoAhora ? ('' as IdPaso) : p.id)}
                className="flex w-full items-center gap-3 p-3 text-left"
              >
                {ok ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" aria-hidden />
                ) : (
                  <Circle className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium text-foreground">
                    {i + 1}. {p.titulo}
                    <span className="sr-only">{ok ? ' — hecho' : ' — pendiente'}</span>
                  </span>
                  <span className="block text-xs text-muted-foreground">{p.detalle}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${abiertoAhora ? 'rotate-180' : ''}`}
                  aria-hidden
                />
              </button>
              {abiertoAhora && (
                <div className="border-t border-border p-3">
                  {p.id === 'credenciales' && <PasoCredenciales conexion={conexion} />}
                  {p.id === 'permisos' && <PasoPermisos conexion={conexion} />}
                  {p.id === 'secreto' && <PasoSecreto conexion={conexion} />}
                  {p.id === 'webhook' && <PasoWebhook conexion={conexion} />}
                </div>
              )}
            </li>
          )
        })}
      </ol>
    </section>
  )
}

function PasoCredenciales({ conexion }: { conexion: EstadoConexionAgente }) {
  const tenant = useTenant()
  const [locationId, setLocationId] = useState('')
  const [token, setToken] = useState('')
  const [guardando, setGuardando] = useState(false)
  const { estado } = conexion

  async function guardar() {
    const updates: Record<string, string> = {}
    if (locationId.trim()) updates.GHL_LOCATION_ID = locationId.trim()
    if (token.trim()) updates.GHL_API_TOKEN = token.trim()
    if (Object.keys(updates).length === 0) return toast.error('Rellena al menos uno de los dos campos')
    setGuardando(true)
    const ok = await guardarAjustes(tenant, updates)
    setGuardando(false)
    if (!ok) return
    setLocationId('')
    setToken('')
    toast.success('Guardado')
    await conexion.refrescar()
  }

  return (
    <div className="space-y-3 text-sm">
      <ol className="list-decimal space-y-1 pl-5 text-xs text-muted-foreground">
        <li>
          <span className="text-foreground">Location ID:</span> abre tu subcuenta de GHL y mira la barra de direcciones:
          verás <code className="rounded bg-muted px-1">…/location/XXXX/…</code>. Copia ese trozo.
        </li>
        <li>
          <span className="text-foreground">Token:</span> en GHL, Settings → Private Integrations → New. Marca los
          permisos de conversaciones y mensajes (lectura y escritura) además de contactos y calendarios. El token
          empieza por <code className="rounded bg-muted px-1">pit-</code> y solo se ve una vez: cópialo antes de cerrar.
        </li>
      </ol>
      <div className="grid gap-2 md:grid-cols-2">
        <label className="space-y-1 text-xs text-muted-foreground">
          Location ID {estado.locationConfigurado && <span className="text-emerald-500">· guardado</span>}
          <input
            className={campo}
            value={locationId}
            onChange={(e) => setLocationId(e.target.value)}
            placeholder={estado.locationConfigurado ? 'Déjalo vacío para conservarlo' : 'SZwf…'}
            autoComplete="off"
          />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Token {estado.tokenConfigurado && <span className="text-emerald-500">· guardado</span>}
          <input
            className={campo}
            type="password"
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder={estado.tokenConfigurado ? 'Déjalo vacío para conservarlo' : 'pit-…'}
            autoComplete="off"
          />
        </label>
      </div>
      <Button type="button" size="sm" disabled={guardando} onClick={guardar}>
        {guardando ? 'Guardando…' : 'Guardar'}
      </Button>
    </div>
  )
}

function PasoPermisos({ conexion }: { conexion: EstadoConexionAgente }) {
  const { estado } = conexion
  const sinCredenciales = !estado.tokenConfigurado || !estado.locationConfigurado
  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        Comprobamos que GHL deja <strong>leer</strong> las conversaciones con ese token. No podemos verificar el permiso
        de escribir sin mandar un mensaje de verdad: si al aprobar un borrador el envío falla, revisa que el token tenga
        escritura de mensajes.
      </p>
      {estado.permisoConversaciones === 'sin_permiso' && (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2 text-xs"
        >
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          GHL rechaza el token para conversaciones. En GHL: Settings → Private Integrations → tu integración → añade
          conversaciones y mensajes, guarda y vuelve a pulsar Comprobar.
        </p>
      )}
      {estado.permisoConversaciones === 'error' && (
        <p role="alert" className="text-xs text-destructive">
          No se pudo hablar con GHL. Reintenta en un momento.
        </p>
      )}
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={sinCredenciales || conexion.comprobando}
        onClick={() => conexion.comprobarPermisos()}
      >
        <RefreshCw className="mr-1.5 h-3.5 w-3.5" aria-hidden />
        {conexion.comprobando ? 'Comprobando…' : 'Comprobar permisos'}
      </Button>
      {sinCredenciales && <p className="text-xs text-muted-foreground">Primero guarda el token y el Location ID.</p>}
    </div>
  )
}

function PasoSecreto({ conexion }: { conexion: EstadoConexionAgente }) {
  const tenant = useTenant()
  const [generado, setGenerado] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const existe = conexion.estado.secretoConfigurado

  async function guardar() {
    if (!generado) return
    setGuardando(true)
    const ok = await guardarAjustes(tenant, { GHL_WEBHOOK_SECRET: generado })
    setGuardando(false)
    if (!ok) return
    toast.success('Guardada. Pégala ahora en GHL (siguiente paso)')
    setConfirmar(false)
    await conexion.refrescar()
  }

  return (
    <div className="space-y-3 text-sm">
      <p className="text-xs text-muted-foreground">
        Es una contraseña que eliges tú. Va en <strong>dos sitios, idéntica</strong>: aquí y en GHL (cabecera{' '}
        <code className="rounded bg-muted px-1">x-ghl-secret</code>). Si no coinciden, GHL manda los mensajes y nosotros
        los rechazamos.
      </p>
      {existe && (
        <p className="text-xs text-amber-500">
          Ya hay una guardada, y es la <strong>misma que usa el webhook de citas de GHL</strong>. Si la cambias, tendrás
          que actualizarla también en los workflows de citas.
        </p>
      )}
      {!generado ? (
        <Button type="button" size="sm" variant="outline" onClick={() => setGenerado(generarSecreto())}>
          <KeyRound className="mr-1.5 h-3.5 w-3.5" aria-hidden />
          {existe ? 'Generar una nueva' : 'Generar contraseña'}
        </Button>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted p-2 text-xs">{generado}</code>
            <Button type="button" size="sm" variant="outline" onClick={() => copiar(generado, 'Copiada')}>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Copiar contraseña</span>
            </Button>
          </div>
          {existe && !confirmar ? (
            <Button type="button" size="sm" variant="destructive" onClick={() => setConfirmar(true)}>
              Reemplazar la guardada…
            </Button>
          ) : (
            <Button type="button" size="sm" disabled={guardando} onClick={guardar}>
              {guardando ? 'Guardando…' : existe ? 'Sí, reemplazar y guardar' : 'Guardar'}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function PasoWebhook({ conexion }: { conexion: EstadoConexionAgente }) {
  const tenant = useTenant()
  const url = `${typeof window === 'undefined' ? '' : window.location.origin}/api/${tenant}/evergreen/webhooks/ghl-mensajes`
  const { estado, conexion: c } = conexion
  const diag = c?.diagnostico ?? null
  return (
    <div className="space-y-3 text-sm">
      <ol className="list-decimal space-y-1.5 pl-5 text-xs text-muted-foreground">
        <li>
          En GHL: <span className="text-foreground">Automation → Workflows</span>. Crea un workflow con el disparador{' '}
          <span className="text-foreground">«Customer Replied»</span> (mensaje del lead) y otro con{' '}
          <span className="text-foreground">«Message sent»</span> (el vuestro).
        </li>
        <li>
          En cada uno añade la acción <span className="text-foreground">Custom Webhook</span>, método{' '}
          <span className="text-foreground">POST</span>, con esta dirección:
          <span className="mt-1 flex items-center gap-2">
            <code className="min-w-0 flex-1 break-all rounded bg-muted p-2 text-xs text-foreground">{url}</code>
            <Button type="button" size="sm" variant="outline" onClick={() => copiar(url, 'Dirección copiada')}>
              <Copy className="h-3.5 w-3.5" aria-hidden />
              <span className="sr-only">Copiar dirección</span>
            </Button>
          </span>
        </li>
        <li>
          Cabecera <code className="rounded bg-muted px-1">x-ghl-secret</code> con la contraseña del paso anterior.
        </li>
        <li>
          En el cuerpo manda:{' '}
          {CAMPOS_OBLIGATORIOS.map((x) => (
            <code key={x} className="mr-1 rounded bg-muted px-1">
              {x}
            </code>
          ))}
          y, recomendados,{' '}
          {CAMPOS_RECOMENDADOS.map((x) => (
            <code key={x} className="mr-1 rounded bg-muted px-1">
              {x}
            </code>
          ))}
          . <span className="text-foreground">origen</span> puede valer{' '}
          <code className="rounded bg-muted px-1">comentario</code>,{' '}
          <code className="rounded bg-muted px-1">seguidor</code> o{' '}
          <code className="rounded bg-muted px-1">privado</code>: es lo que permite separar los KPIs por cómo llegó cada
          persona.
        </li>
        <li>Publica el workflow y escribe un DM de prueba al perfil conectado.</li>
      </ol>
      {estado.ultimoEntranteEn ? (
        <p className="flex items-center gap-2 text-xs text-emerald-500">
          <CheckCircle2 className="h-4 w-4" aria-hidden /> Último mensaje recibido:{' '}
          {new Date(estado.ultimoEntranteEn).toLocaleString('es-ES')}
        </p>
      ) : (
        <p role="status" className="text-xs text-muted-foreground">
          Esperando el primer mensaje… se comprueba solo cada pocos segundos.
        </p>
      )}
      {diag && (
        <p role="alert" className="rounded-md border border-amber-500/40 bg-amber-500/10 p-2 text-xs">
          GHL ha llamado pero el cuerpo venía incompleto. Faltan: <strong>{diag.faltan.join(', ') || '—'}</strong>
          {diag.recomendados.length > 0 && <> · recomendados: {diag.recomendados.join(', ')}</>}. Corrige el cuerpo del
          Custom Webhook y manda otro DM.
        </p>
      )}
    </div>
  )
}
