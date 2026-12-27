'use client'

import Link from 'next/link'
import { useState } from 'react'
import { toast } from 'sonner'
import { Estado } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ALL_FIELDS } from '@/lib/integrations-catalog'
import type { Plataforma } from '@/lib/conversiones/catalogo'
import { NOMBRE_PLATAFORMA, estadoPlataforma } from '@/lib/tracking/sitios'
import { formatNumber } from '@/lib/utils'
import { guardarAjustes, pedir, type Clave, type Conversiones } from './guardar'
import { Apartado, Aviso, Ficha, FilaInterruptor } from './piezas'

const CLAVES: Record<Plataforma, string[]> = {
  meta: ['META_PIXEL_ID', 'META_ACCESS_TOKEN'],
  tiktok: ['TIKTOK_PIXEL_CODE', 'TIKTOK_EVENTS_TOKEN'],
  google_ads: [
    'GOOGLE_ADS_CUSTOMER_ID',
    'GOOGLE_ADS_DEVELOPER_TOKEN',
    'GOOGLE_ADS_CLIENT_ID',
    'GOOGLE_ADS_CLIENT_SECRET',
    'GOOGLE_ADS_REFRESH_TOKEN',
  ],
}
const INTERRUPTOR: Record<Plataforma, string> = {
  meta: 'META_CAPI_ENABLED',
  tiktok: 'TIKTOK_EVENTS_ENABLED',
  google_ads: 'GOOGLE_ADS_CONVERSIONS_ENABLED',
}
const TODOS_LOS_PASOS = [
  { id: 'lead', cuando: 'Deja sus datos', clave: 'GOOGLE_ADS_CA_LEAD' },
  { id: 'lead_cualificado', cuando: 'Deja sus datos y encaja', clave: 'GOOGLE_ADS_CA_LEAD_CUALIFICADO' },
  { id: 'agenda', cuando: 'Reserva una llamada', clave: 'GOOGLE_ADS_CA_AGENDA' },
  { id: 'asistencia', cuando: 'Asiste a la llamada', clave: 'GOOGLE_ADS_CA_ASISTENCIA' },
  { id: 'venta', cuando: 'Compra (primer cobro)', clave: 'GOOGLE_ADS_CA_VENTA' },
] as const

/** Los hechos que la app envía de verdad. Con «solo cualificados», el lead a secas no existe. */
export const pasosDe = (soloCualificados: boolean) =>
  TODOS_LOS_PASOS.filter((x) => x.id !== 'lead' || !soloCualificados)

const MOTIVOS: Record<string, string> = {
  destino_apagado_o_sin_configurar: 'faltan datos de conexión o alguno no es válido.',
  falta_codigo_de_prueba: 'falta el código de prueba (empieza por TEST).',
  sin_senal_de_emparejamiento: 'el contacto de prueba no trae datos para emparejar.',
  sin_accion_de_conversion: 'este paso no tiene número de conversión en Google Ads.',
}

function CampoClave({
  clave,
  guardada,
  valor,
  onCambiar,
}: {
  clave: string
  guardada?: Clave
  valor: string | undefined
  onCambiar: (v: string) => void
}) {
  const campo = ALL_FIELDS.find((f) => f.key === clave)
  const [editando, setEditando] = useState(false)
  if (!campo) return null
  const hay = (guardada?.source ?? 'none') !== 'none'
  return (
    <div className="space-y-1.5">
      <Label htmlFor={clave}>{campo.label.replace('Acción de conversión · ', '')}</Label>
      {campo.secret && hay && !editando ? (
        <div className="flex h-9 items-center justify-between gap-3 rounded-md border border-border pl-3 text-sm">
          <span className="text-muted-foreground">Guardado</span>
          <Button type="button" size="sm" variant="ghost" onClick={() => setEditando(true)}>
            Cambiar
          </Button>
        </div>
      ) : (
        <Input
          id={clave}
          type={campo.secret ? 'password' : 'text'}
          autoComplete={campo.secret ? 'new-password' : 'off'}
          data-1p-ignore
          data-lpignore="true"
          placeholder={campo.placeholder}
          value={valor ?? guardada?.value ?? ''}
          onChange={(e) => onCambiar(e.target.value)}
        />
      )}
      {campo.help && <p className="text-xs text-muted-foreground">{campo.help}</p>}
    </div>
  )
}

export function FichaPlataforma({
  tenant,
  plataforma: p,
  conv,
  ajustes,
  onCambio,
  onEnvio,
}: {
  tenant: string
  plataforma: Plataforma
  conv: Conversiones
  ajustes: Record<string, Clave> | null
  onCambio: () => Promise<void>
  onEnvio: () => void
}) {
  const [borrador, setBorrador] = useState<Record<string, string>>({})
  const [guardados, setGuardados] = useState(0)
  const [ocupado, setOcupado] = useState(false)
  const [codigo, setCodigo] = useState('')
  const pasos = pasosDe(conv.estado.soloCualificados)
  const [evento, setEvento] = useState<string>(pasos[0].id)
  const [prueba, setPrueba] = useState<{ bien: boolean; texto: string } | null>(null)
  const nombre = NOMBRE_PLATAFORMA[p]
  const d = conv.estado.destinos.find((x) => x.plataforma === p)
  if (!d) return null
  const estado = estadoPlataforma(d, conv.estado, conv.barrido7d)
  const b = conv.barrido7d?.[p]

  const guardar = async (cambios: Record<string, string>, hecho: string) => {
    setOcupado(true)
    try {
      await guardarAjustes(tenant, cambios)
      toast.success(hecho)
      await onCambio()
      setBorrador({})
      setGuardados((n) => n + 1)
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se ha podido guardar')
    } finally {
      setOcupado(false)
    }
  }
  const probar = async () => {
    setOcupado(true)
    setPrueba(null)
    try {
      const { resultado: r } = await pedir<{
        resultado: { estado: 'enviado' | 'omitido' | 'fallido'; motivo?: string; error?: string }
      }>(`/api/${tenant}/evergreen/settings/integraciones/conversiones`, 'POST', {
        plataforma: p,
        evento,
        testEventCode: codigo.trim() || undefined,
      })
      setPrueba(
        r.estado === 'enviado'
          ? {
              bien: true,
              texto:
                p === 'google_ads'
                  ? 'Google Ads acepta la petición. No ha creado ninguna conversión.'
                  : `Enviado. Tiene que aparecer en la herramienta de eventos de prueba de ${nombre}.`,
            }
          : {
              bien: false,
              texto:
                r.estado === 'omitido'
                  ? `No se ha enviado: ${MOTIVOS[r.motivo ?? ''] ?? r.motivo}`
                  : `${nombre} lo ha rechazado: ${r.error}`,
            }
      )
    } catch (e) {
      setPrueba({ bien: false, texto: e instanceof Error ? e.message : 'No se ha podido enviar la prueba' })
    } finally {
      setOcupado(false)
    }
  }
  const campo = (clave: string) => (
    <CampoClave
      // Tras guardar se vuelve a montar: el secreto queda otra vez tapado.
      key={`${clave}:${guardados}`}
      clave={clave}
      guardada={ajustes?.[clave]}
      valor={borrador[clave]}
      onCambiar={(v) => setBorrador((x) => ({ ...x, [clave]: v }))}
    />
  )

  return (
    <Ficha
      titulo={nombre}
      queEs={`${nombre} aprende quién agenda, asiste y compra, y busca a más personas como ellas.`}
    >
      <Apartado>
        <Estado tono={estado.tono}>{estado.texto}</Estado>
        {b && b.enviados + b.fallidos + b.omitidos > 0 ? (
          <p className="text-xs text-muted-foreground">
            Últimos 7 días: {formatNumber(b.enviados)} enviados
            {b.fallidos ? `, ${formatNumber(b.fallidos)} rechazados` : ''}
            {b.omitidos ? `, ${formatNumber(b.omitidos)} sin enviar` : ''}
          </p>
        ) : null}
        <FilaInterruptor
          titulo={`Enviar a ${nombre}`}
          detalle={d.configurado ? 'Haz antes una prueba, aquí abajo.' : 'Rellena primero la conexión.'}
          activo={d.habilitado}
          disabled={ocupado || (!d.configurado && !d.habilitado)}
          onCambiar={(v) =>
            void guardar({ [INTERRUPTOR[p]]: v ? '1' : '0' }, v ? `${nombre} encendida` : `${nombre} apagada`)
          }
        />
        {d.configurado && d.habilitado && !conv.estado.emisorActivo ? (
          <div className="space-y-2">
            <Aviso>El envío general está apagado: todavía no sale nada.</Aviso>
            <Button type="button" size="sm" variant="outline" onClick={onEnvio}>
              Revisar el envío
            </Button>
          </div>
        ) : null}
      </Apartado>

      <Apartado titulo="Conexión">
        {ajustes === null ? (
          <p className="text-xs text-muted-foreground">
            No se han podido leer los datos guardados. Cierra y vuelve a intentarlo.
          </p>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault()
              void guardar(borrador, 'Conexión guardada')
            }}
          >
            {CLAVES[p].map(campo)}
            {p === 'google_ads' && (
              <div className="space-y-4 border-t border-border pt-4">
                <div>
                  <p className="text-sm font-medium">Número de conversión de cada paso</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    En Google Ads › Objetivos › Conversiones, abre cada una: es el número «ctId» de la dirección. Sin
                    número, ese paso no se envía.
                  </p>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">{pasos.map((x) => campo(x.clave))}</div>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={ocupado || !Object.keys(borrador).some((k) => borrador[k] !== (ajustes?.[k]?.value ?? ''))}
              >
                Guardar
              </Button>
              <Link
                href={`/${tenant}/settings/integraciones?abrir=${p}`}
                className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
              >
                Todas las opciones de {nombre}
              </Link>
            </div>
          </form>
        )}
      </Apartado>

      {d.configurado && (
        <Apartado titulo="Hacer una prueba">
          <p className="text-xs text-muted-foreground">
            {p === 'google_ads'
              ? 'Google comprueba la conexión con un contacto inventado. No crea nada.'
              : `Usa un contacto inventado y no cuenta en tus campañas. Copia el código TEST en ${
                  p === 'meta' ? 'Administrador de eventos › Probar eventos' : 'tu píxel de TikTok › Test Events'
                }.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <select
              aria-label="Paso que quieres probar"
              value={evento}
              onChange={(e) => setEvento(e.target.value)}
              className="h-9 rounded-md border border-border bg-transparent px-2 text-sm max-sm:h-10 max-sm:w-full"
            >
              {pasos.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.cuando}
                </option>
              ))}
            </select>
            {p !== 'google_ads' && (
              <Input
                className="w-36 max-sm:w-full"
                aria-label="Código de prueba"
                placeholder="TEST12345"
                value={codigo}
                onChange={(e) => setCodigo(e.target.value)}
              />
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => void probar()}
              disabled={ocupado || (p !== 'google_ads' && !codigo.trim())}
            >
              Enviar prueba
            </Button>
          </div>
          {prueba && (
            <p role="status" className={prueba.bien ? 'text-sm' : 'text-sm text-[hsl(var(--mal))]'}>
              {prueba.texto}
            </p>
          )}
        </Apartado>
      )}
    </Ficha>
  )
}
