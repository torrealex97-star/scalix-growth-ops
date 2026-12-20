import { after, NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getTenantConfigWithFallback } from '@/lib/config'
import { isValidWebhookSecret } from '@/lib/webhooks/verifySecret'
import { normalizarMensajeGhl } from '@/lib/conversaciones/ingesta'
import { leerContactoGhl } from '@/lib/conversaciones/contacto-ghl'
import { registrarMensaje } from '@/lib/conversaciones/persistir'
import { marcarEcoDeIA } from '@/lib/conversaciones/eco'
import { cfgDesdeEnv, descargarUsuariosGhl } from '@/lib/ghl/conversaciones'
import { procesarMensajeEntrante } from '@/lib/conversaciones/orquestador'
import { depsReales } from '@/lib/conversaciones/deps-reales'
import { procesarAutomatizacionesEntrante, procesarOutboxTenant } from '@/lib/conversaciones/automatizaciones-bd'
import { CLAVE_CONFIG_AGENTE, leerConfigAgente, modoParaNuevas } from '@/lib/conversaciones/config'
import { CLAVE_DIAGNOSTICO_WEBHOOK, diagnosticarCuerpo } from '@/lib/conversaciones/diagnostico-webhook'

export const runtime = 'nodejs'
// after() hereda este tope: el agente puede encadenar resumen + respuesta de IA + envío por GHL (cada llamada de IA
// admite hasta 45 s). Con 10 s la plataforma mataba el proceso a medias, sin traspaso ni registro.
export const maxDuration = 60

// WEBHOOK DE MENSAJES DE GHL (InboundMessage / OutboundMessage) → bandeja de Conversaciones.
//
// Mismo secreto y misma cabecera que el webhook de citas (`x-ghl-secret`, GHL_WEBHOOK_SECRET por subcuenta):
// se configura con una acción «Custom Webhook» de un workflow de GHL. Subcuenta inexistente y secreto
// incorrecto responden IGUAL (401) para no poder enumerar subcuentas.
//
// Responde 200 también cuando el cuerpo no es un mensaje guardable (no hay nada que reintentar) y 500 solo si
// fallamos nosotros, para que GHL reintente: la ingesta es idempotente por id de mensaje.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: tenantRow, error: tenantErr } = await sb
    .from('tenants')
    .select('id, status')
    .eq('slug', tenant)
    .eq('status', 'active')
    .maybeSingle()
  // Un fallo de BD NO es «secreto inválido»: GHL no reintenta el 401 y el mensaje se perdería.
  if (tenantErr) {
    console.error('[ghl-mensajes] no se pudo comprobar la subcuenta:', tenantErr.message)
    return NextResponse.json({ error: 'No se pudo comprobar la subcuenta' }, { status: 500 })
  }
  if (!tenantRow) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const cfg = await getTenantConfigWithFallback(tenantRow.id as string, true)
  const esperado = cfg.GHL_WEBHOOK_SECRET || process.env.GHL_WEBHOOK_SECRET
  if (!isValidWebhookSecret(req.headers.get('x-ghl-secret'), esperado)) {
    console.warn(`[ghl-mensajes] 401 en "${tenant}": secreto ausente o distinto`)
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }

  const crudo = await req.text()
  if (crudo.length > 200_000) return NextResponse.json({ error: 'Cuerpo demasiado grande' }, { status: 413 })
  let payload: unknown
  try {
    payload = JSON.parse(crudo)
  } catch {
    return NextResponse.json({ error: 'JSON inválido' }, { status: 400 })
  }

  // Petición AUTENTICADA pero con el cuerpo incompleto: se guardan los NOMBRES de los campos que faltan (nunca los
  // valores) para que «Agente de IA» le diga a la persona qué añadir en el Custom Webhook de GHL. Solo se escribe
  // si falta algo, no por cada mensaje correcto.
  const faltas = diagnosticarCuerpo(payload)
  if (faltas) {
    const { error: errDiag } = await sb.from('integration_settings').upsert(
      {
        tenant_id: tenantRow.id as string,
        key: CLAVE_DIAGNOSTICO_WEBHOOK,
        value: JSON.stringify(faltas),
        is_secret: false,
        label: 'Último cuerpo incompleto del webhook de mensajes de GHL (solo nombres de campos)',
      },
      { onConflict: 'tenant_id,key' }
    )
    if (errDiag) console.warn('[ghl-mensajes] no se pudo guardar el diagnóstico:', errDiag.message)
  }

  const normalizado = normalizarMensajeGhl(payload)
  if (!normalizado) return NextResponse.json({ ok: true, guardado: false, motivo: 'no es un mensaje guardable' })
  // El eco de un envío del agente de IA se guarda como mensaje de la IA, no como respuesta de una persona.
  const eco = await marcarEcoDeIA(sb, tenantRow.id as string, normalizado)
  // Si el mensaje es el eco de un envío de la IA, su `userId` es el de la cuenta que envía, no un setter: no se usa.
  const mensaje = eco.autor === 'ia' ? { ...eco, asignadoExternoId: undefined } : eco
  const ghlCfg = cfgDesdeEnv({ GHL_API_TOKEN: cfg.GHL_API_TOKEN, GHL_LOCATION_ID: cfg.GHL_LOCATION_ID })

  // Modo con el que nacen las conversaciones nuevas (el que se eligió en «Agente de IA»). Se lee solo si hay que
  // crear una; si no se puede leer, nace con la IA apagada.
  const r = await registrarMensaje(sb, tenantRow.id as string, mensaje, {
    modoNuevas: async () => {
      const { data, error } = await sb
        .from('integration_settings')
        .select('value')
        .eq('tenant_id', tenantRow.id as string)
        .eq('key', CLAVE_CONFIG_AGENTE)
        .maybeSingle()
      if (error) return 'off'
      return modoParaNuevas(leerConfigAgente((data as { value?: string } | null)?.value ?? null).config)
    },
    // Contacto: si el payload no trae nombre, se lee su ficha en GHL para no dejar la conversación sin nombre.
    // Se llama solo si la conversación no tiene contacto vinculado; si falla, se guarda el mensaje igual.
    leerContacto: async (externalId) => {
      if (!ghlCfg) return null
      return leerContactoGhl(ghlCfg, externalId, fetch, Date.now() + 4_000)
    },
    // Setter humano: el webhook trae su id (`assignedTo` o el usuario del mensaje); aquí se resuelve el nombre.
    // Solo se llama si la conversación nace o cambia de asignado (ver registrarMensaje).
    nombreAsignado: async (externalId) => {
      if (!ghlCfg) return null
      try {
        const usuarios = await descargarUsuariosGhl(ghlCfg, { deadlineMs: Date.now() + 4_000 })
        return usuarios.get(externalId)?.name ?? null
      } catch {
        return null
      }
    },
  })
  if (!r.ok) {
    console.error('[ghl-mensajes] no se pudo guardar el mensaje:', r.error)
    return NextResponse.json({ error: 'No se pudo guardar el mensaje' }, { status: 500 })
  }

  // Un mensaje ENTRANTE NUEVO puede activar una automatización (regla determinista) o, si ninguna responde, al
  // agente de IA. Va en segundo plano para responder a GHL al instante; las dos capas son idempotentes y dejan
  // auditoría. La automatización va ANTES de la cola: un mensaje nuevo cancela los seguimientos pendientes de la
  // conversación y un seguimiento viejo no debe salir encima. Después se procesan las esperas que ya tocan.
  if (r.nuevo && mensaje.direccion === 'entrante') {
    const tenantId = tenantRow.id as string
    after(async () => {
      try {
        const deps = await depsReales(tenantId)
        const auto = await procesarAutomatizacionesEntrante(
          sb,
          tenantId,
          r.conversationId,
          { mensajeId: mensaje.externalId, texto: mensaje.texto },
          deps
        )
        if (!auto.ok) console.warn('[ghl-mensajes] automatizaciones:', auto.error)
        else if (auto.error) console.warn('[ghl-mensajes] automatización:', auto.error)
        try {
          const outbox = await procesarOutboxTenant(sb, tenantId, deps, { deadline: Date.now() + 8_000, limite: 5 })
          if (!outbox.ok) console.warn('[ghl-mensajes] cola de automatizaciones:', outbox.error)
        } catch (e) {
          console.warn('[ghl-mensajes] cola de automatizaciones:', e instanceof Error ? e.message : e)
        }
        // Si una automatización respondió o tomó el control, la IA no habla encima.
        if (auto.ok && auto.maneja) return
        const res = await procesarMensajeEntrante(sb, tenantId, r.conversationId, mensaje.externalId, deps)
        if (res.accion === 'error') console.warn('[ghl-mensajes] agente:', res.error)
      } catch (e) {
        console.error('[ghl-mensajes] el agente falló:', e instanceof Error ? e.message : e)
      }
    })
  }
  return NextResponse.json({ ok: true, guardado: true, nuevo: r.nuevo })
}
