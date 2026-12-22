import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import { serviceClient } from '@/lib/integrations/citas-sync'
import { fetchAllRows } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES = new Set(['admin', 'director', 'manager'])
const GHL_BASE = 'https://services.leadconnectorhq.com'
const PRESUPUESTO_MS = 45_000
const LOTE = 100
const LOTE_INSERT = 200

type GhlRecipient = {
  id?: string | null
  contactId?: string | null
  email?: string | null
  contactName?: string | null
  firstName?: string | null
  lastName?: string | null
  hasCompleted?: boolean | null
}

type GhlDocument = {
  _id?: string | null
  documentId?: string | null
  name?: string | null
  status?: string | string[] | null
  deleted?: boolean | null
  createdAt?: string | null
  updatedAt?: string | null
  url?: string | null
  recipients?: GhlRecipient[] | null
}

type GhlResponse = { documents?: GhlDocument[]; total?: number }

const estados = (d: GhlDocument): string[] =>
  (Array.isArray(d.status) ? d.status : d.status ? [d.status] : []).map((s) => String(s).toLowerCase())

const estadoContrato = (d: GhlDocument): 'pendiente' | 'enviado' | 'firmado' => {
  const s = estados(d)
  if (s.some((x) => x === 'completed' || x === 'accepted')) return 'firmado'
  if (s.some((x) => x === 'sent' || x === 'viewed')) return 'enviado'
  return 'pendiente'
}

async function traerDocumentos(
  token: string,
  locationId: string,
  limite: number
): Promise<{ docs: GhlDocument[]; completo: boolean }> {
  const docs: GhlDocument[] = []
  for (let skip = 0; skip < 2000; skip += LOTE) {
    const restante = limite - Date.now()
    if (restante < 2000) return { docs, completo: false }
    const qs = new URLSearchParams({ locationId, limit: String(LOTE), skip: String(skip) })
    const res = await fetch(`${GHL_BASE}/proposals/document?${qs}`, {
      headers: { Authorization: `Bearer ${token}`, Version: 'v3', Accept: 'application/json' },
      signal: AbortSignal.timeout(Math.min(20_000, restante)),
    })
    if (!res.ok) {
      const texto = await res.text().catch(() => '')
      throw new Error(`GHL respondió ${res.status}${texto ? `: ${texto.slice(0, 200)}` : ''}`)
    }
    const body = (await res.json()) as GhlResponse
    const lote = body.documents ?? []
    docs.push(...lote)
    if (lote.length < LOTE || (typeof body.total === 'number' && docs.length >= body.total)) {
      return { docs, completo: true }
    }
  }
  return { docs, completo: false }
}

/**
 * Importa a la app los contratos/documentos que ya existen en GHL (Documents & Contracts API,
 * GET /proposals/document). Idempotente: si el documento ya se importó (por `ghl_document_id`)
 * no se duplica. Los completados/accepted entran como firmados para que el equipo trabaje desde aquí.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.role || !ROLES.has(t.role)) {
    return NextResponse.json({ error: 'No tienes permiso para importar contratos' }, { status: 403 })
  }

  const cfg = await getTenantConfigWithFallback(t.tenantId, true)
  const token = cfg.GHL_API_TOKEN?.trim()
  const locationId = cfg.GHL_LOCATION_ID?.trim()
  if (!token || !locationId) {
    return NextResponse.json(
      { error: 'GHL no está configurado en Integraciones (faltan GHL_API_TOKEN o GHL_LOCATION_ID)' },
      { status: 400 }
    )
  }

  const limite = Date.now() + PRESUPUESTO_MS
  let lectura: { docs: GhlDocument[]; completo: boolean }
  try {
    lectura = await traerDocumentos(token, locationId, limite)
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : 'No se pudieron leer los documentos de GHL' },
      { status: 502 }
    )
  }
  const activos = lectura.docs.filter((d) => !d.deleted)
  const sb = serviceClient()

  const [contractsRes, contactsRes] = await Promise.all([
    fetchAllRows<{ id: string; signer_data: Record<string, unknown> | null }>(() =>
      sb.from('contracts').select('id,signer_data').eq('tenant_id', t.tenantId).order('id')
    ),
    fetchAllRows<{ id: string; ghl_contact_id: string | null; email: string | null }>(() =>
      sb.from('contacts').select('id,ghl_contact_id,email').eq('tenant_id', t.tenantId).order('id')
    ),
  ])
  if (contractsRes.error || contactsRes.error) {
    return NextResponse.json(
      { error: contractsRes.error ?? contactsRes.error ?? 'No se pudieron leer los contratos' },
      { status: 500 }
    )
  }

  const yaImportados = new Set<string>()
  for (const c of contractsRes.rows) {
    const gid = c.signer_data && typeof c.signer_data === 'object' ? c.signer_data.ghl_document_id : null
    if (typeof gid === 'string' && gid) yaImportados.add(gid)
  }
  const porGhl = new Map<string, string>()
  const porEmail = new Map<string, string>()
  for (const c of contactsRes.rows) {
    if (c.ghl_contact_id) porGhl.set(c.ghl_contact_id, c.id)
    if (c.email) porEmail.set(c.email.toLowerCase(), c.id)
  }

  let omitidos = 0
  let sinContacto = 0
  const nuevos: Record<string, unknown>[] = []
  for (const d of activos) {
    const gid = String(d.documentId || d._id || '').trim()
    if (!gid) continue
    if (yaImportados.has(gid)) {
      omitidos++
      continue
    }
    const recips = d.recipients ?? []
    const firma = recips.find((r) => r.hasCompleted) ?? recips[0]
    const ghlContact = String(firma?.id ?? firma?.contactId ?? '').trim()
    const email = firma?.email?.trim().toLowerCase() ?? ''
    const contactId = (ghlContact && porGhl.get(ghlContact)) || (email && porEmail.get(email)) || null
    if (!contactId) sinContacto++

    const status = estadoContrato(d)
    const firmado = status === 'firmado'
    const nombre =
      d.name?.trim() ||
      [firma?.contactName, firma?.firstName, firma?.lastName].filter(Boolean).join(' ').trim() ||
      `Contrato GHL ${gid}`
    nuevos.push({
      tenant_id: t.tenantId,
      contact_id: contactId,
      title: nombre,
      url: typeof d.url === 'string' && d.url.trim() ? d.url.trim() : null,
      status,
      signed_at: firmado ? (d.updatedAt ?? d.createdAt ?? new Date().toISOString()) : null,
      created_at: d.createdAt ?? new Date().toISOString(),
      signer_data: {
        source: 'ghl_import',
        ghl_document_id: gid,
        ghl_status: estados(d),
        ghl_updated_at: d.updatedAt ?? null,
      },
    })
    yaImportados.add(gid)
  }

  let importados = 0
  let completo = lectura.completo
  for (let i = 0; i < nuevos.length; i += LOTE_INSERT) {
    if (Date.now() > limite) {
      completo = false
      break
    }
    const lote = nuevos.slice(i, i + LOTE_INSERT)
    const { error } = await sb.from('contracts').insert(lote)
    if (error) {
      return NextResponse.json(
        { error: `Error al guardar los contratos importados: ${error.message}`, importados, omitidos, sinContacto },
        { status: 500 }
      )
    }
    importados += lote.length
  }
  if (importados < nuevos.length) completo = false

  return NextResponse.json({
    ok: true,
    completo,
    totalGhl: activos.length,
    importados,
    omitidos,
    sinContacto,
  })
}
