import { createHash } from 'node:crypto'
import { Resend } from 'resend'
import { getCompanyProfile } from '@/lib/contracts/company'
import { getTenantConfigWithFallback } from '@/lib/config'
import { csvDeCasosRevisados, ErrorRecobro, type cliente } from './servidor'

// ENVÍO DEL INFORME DE RECOBRO POR CORREO (RC-3 del plan 2026-12).
//
// Reglas para no duplicar ni perder casos:
//   · solo agencias activas con canal 'email' y correo de reporte válido;
//   · los casos se reclaman (revisado → enviado) antes de enviar; si el envío falla se revierten
//     a revisado, así un reintento no manda dos veces el mismo caso;
//   · si al reclamar algún caso cambió de estado, se revierte lo reclamado y se pide recargar;
//   · el envío usa las credenciales de Resend de la subcuenta (Integraciones) con fallback al entorno,
//     igual que el resto de correos;
//   · queda registro en recovery_events (por caso) y recovery_exports (tipo email_reporte).

type Sb = ReturnType<typeof cliente>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function escaparHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export type ResultadoEnvioCorreo = { casos: number; messageId: string | null; aviso: string | null }

async function revertirReclamo(sb: Sb, tenantId: string, ids: string[]): Promise<string | null> {
  if (ids.length === 0) return null
  const { error } = await sb
    .from('recovery_cases')
    .update({ estado: 'revisado', enviado_at: null })
    .eq('tenant_id', tenantId)
    .eq('estado', 'enviado')
    .in('id', ids)
  return error ? error.message : null
}

export async function enviarInformeAgencia(
  sb: Sb,
  tenantId: string,
  userId: string | null,
  agencyIdInput: unknown
): Promise<ResultadoEnvioCorreo> {
  const agencyId = typeof agencyIdInput === 'string' ? agencyIdInput.trim() : ''
  if (!UUID.test(agencyId)) throw new ErrorRecobro('Elige la agencia a la que se envía el informe.')

  const { data: agencia, error: errAgencia } = await sb
    .from('recovery_agencies')
    .select('id, nombre, activa, canal, email_reporte')
    .eq('id', agencyId)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  if (errAgencia) throw new Error(`No se pudo leer la agencia: ${errAgencia.message}`)
  if (!agencia || !agencia.activa) throw new ErrorRecobro('La agencia no existe o está inactiva.')
  if (agencia.canal !== 'email')
    throw new ErrorRecobro('Esta agencia no usa el canal correo. Cambia el canal o exporta por CSV.')
  const destinatario = String(agencia.email_reporte ?? '').trim()
  if (!EMAIL.test(destinatario)) throw new ErrorRecobro('La agencia no tiene un correo de reporte válido.')

  const { csv, ids, hoy } = await csvDeCasosRevisados(sb, tenantId, agencyId)
  if (ids.length === 0) {
    throw new ErrorRecobro('No hay casos revisados para esta agencia. Aprueba primero los borradores.')
  }

  const [cfg, company] = await Promise.all([
    getTenantConfigWithFallback(tenantId, true),
    getCompanyProfile(sb, tenantId),
  ])
  const apiKey = (cfg.RESEND_API_KEY ?? '').trim()
  if (!apiKey)
    throw new ErrorRecobro('Falta configurar Resend en Integraciones (o RESEND_API_KEY) para enviar el informe.')
  const from = (cfg.RESEND_FROM ?? '').trim() || `${company.name} <onboarding@resend.dev>`

  // Reclamo atómico de los casos revisados (un solo UPDATE).
  const ahora = new Date().toISOString()
  const { data: reclamados, error: errReclamo } = await sb
    .from('recovery_cases')
    .update({ estado: 'enviado', enviado_at: ahora })
    .eq('tenant_id', tenantId)
    .eq('estado', 'revisado')
    .eq('agency_id', agencyId)
    .in('id', ids)
    .select('id')
  if (errReclamo) throw new Error(`No se pudieron preparar los casos para el envío: ${errReclamo.message}`)
  const reclamadosIds = (reclamados ?? []).map((r) => String(r.id))
  if (reclamadosIds.length !== ids.length) {
    await revertirReclamo(sb, tenantId, reclamadosIds)
    throw new ErrorRecobro(
      'Algún caso cambió de estado mientras se preparaba el envío. Recarga la pantalla y repite.',
      409
    )
  }

  const filename = `recobro-${hoy}.csv`
  const asunto = `Informe de recobro — ${company.name} (${hoy})`
  const html = `<div style="font-family:-apple-system,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;line-height:1.6;font-size:15px">
<p>Hola,</p>
<p>Adjuntamos el informe de recobro de <b>${escaparHtml(company.name)}</b> con ${ids.length} caso${ids.length === 1 ? '' : 's'}, a fecha ${hoy}.</p>
<p>Para enviarnos el resultado, responded a este correo con un CSV (o subidlo en la plataforma) con las columnas <code>id_caso</code>, <code>estado</code> y, si aplica, <code>importe_recuperado</code>, <code>fecha</code> y <code>nota</code>. Estados válidos: en gestión, recuperado, cerrado o devuelto.</p>
<p>Gracias.</p>
</div>`

  let messageId: string | null = null
  try {
    const resend = new Resend(apiKey)
    const { data, error: errSend } = await resend.emails.send({
      from,
      ...(company.email ? { reply_to: company.email } : {}),
      to: destinatario,
      subject: asunto,
      html,
      attachments: [{ filename, content: Buffer.from(csv, 'utf8') }],
    })
    if (errSend) throw new Error(errSend.message)
    messageId = data?.id ?? null
  } catch (e) {
    const motivo = e instanceof Error ? e.message : String(e)
    const errReversion = await revertirReclamo(sb, tenantId, ids)
    if (errReversion) {
      console.error('[recobro-correo] falló el envío y no se pudo revertir:', errReversion)
      throw new ErrorRecobro(
        `No se pudo enviar el correo (${motivo}) y los casos quedaron marcados como enviados. Revísalos antes de reintentar.`,
        500
      )
    }
    throw new ErrorRecobro(`No se pudo enviar el correo: ${motivo}`, 422)
  }

  let aviso: string | null = null
  const huella = createHash('sha256').update(csv).digest('hex')
  const [eventos, registro] = await Promise.all([
    sb.from('recovery_events').insert(
      ids.map((id) => ({
        tenant_id: tenantId,
        case_id: id,
        tipo: 'enviado_correo',
        estado: 'enviado',
        detalle: `Informe enviado a ${agencia.nombre}`,
        actor: userId,
      }))
    ),
    sb.from('recovery_exports').insert({
      tenant_id: tenantId,
      agency_id: agencyId,
      tipo: 'email_reporte',
      filas: ids.length,
      huella,
      detalle: { casos: ids, agencia: agencyId, destinatario, messageId },
      actor: userId,
    }),
  ])
  if (eventos.error || registro.error) {
    aviso = 'El correo se envió, pero no se pudo guardar el registro del envío en el historial.'
  }
  return { casos: ids.length, messageId, aviso }
}

export type ResultadoLoteCorreos = {
  agencias: { agencia: string; casos?: number; omitida?: boolean; error?: string }[]
  total: number
}

/**
 * Envía el informe a todas las agencias activas con canal correo de una subcuenta que tengan casos
 * revisados. Se usa en el cron. Una agencia que falla no impide las demás.
 */
export async function enviarInformesPendientes(sb: Sb, tenantId: string): Promise<ResultadoLoteCorreos> {
  const { data: agencias, error } = await sb
    .from('recovery_agencies')
    .select('id, nombre, email_reporte')
    .eq('tenant_id', tenantId)
    .eq('activa', true)
    .eq('canal', 'email')
    .order('nombre')
  if (error) throw new Error(`No se pudieron leer las agencias: ${error.message}`)

  const salida: ResultadoLoteCorreos['agencias'] = []
  let total = 0
  for (const a of agencias ?? []) {
    const nombre = String(a.nombre ?? 'Agencia')
    const email = String(a.email_reporte ?? '').trim()
    if (!EMAIL.test(email)) {
      salida.push({ agencia: nombre, omitida: true })
      continue
    }
    const { count, error: errCount } = await sb
      .from('recovery_cases')
      .select('id', { count: 'exact', head: true })
      .eq('tenant_id', tenantId)
      .eq('agency_id', a.id)
      .eq('estado', 'revisado')
    if (errCount) {
      salida.push({ agencia: nombre, error: errCount.message })
      continue
    }
    if (!count) {
      salida.push({ agencia: nombre, omitida: true })
      continue
    }
    try {
      const res = await enviarInformeAgencia(sb, tenantId, null, a.id)
      salida.push({ agencia: nombre, casos: res.casos })
      total += res.casos
      if (res.aviso) console.warn('[recobro-correo]', nombre, res.aviso)
    } catch (e) {
      salida.push({ agencia: nombre, error: e instanceof Error ? e.message : 'Error al enviar el informe' })
    }
  }
  return { agencias: salida, total }
}
