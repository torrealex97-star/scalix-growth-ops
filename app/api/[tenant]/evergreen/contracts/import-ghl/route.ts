import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfigWithFallback } from '@/lib/config'
import {
  prepararImportacionGhl,
  totalDocumentosGhl,
  type GhlDocument,
  type GhlResponse,
} from '@/lib/contracts/ghl-import'
import { serviceClient } from '@/lib/integrations/citas-sync'
import { fetchAllRows } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'
export const maxDuration = 60

const ROLES = new Set(['admin', 'director', 'manager'])
const GHL_BASE = 'https://services.leadconnectorhq.com'
const PRESUPUESTO_MS = 45_000
const LOTE = 100
const LOTE_INSERT = 200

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
    const total = totalDocumentosGhl(body)
    if (lote.length < LOTE || (total !== null && docs.length >= total)) {
      return { docs, completo: true }
    }
  }
  return { docs, completo: false }
}

/**
 * Importa a la app los contratos/documentos que ya existen en GHL (Documents & Contracts API,
 * GET /proposals/document, Version v3). Idempotente: si el documento ya se importó (por
 * `signer_data.ghl_document_id`) no se duplica. El mapeo de campos y el enlace de contactos viven
 * en `lib/contracts/ghl-import.ts` para probarlos sin red.
 */
export async function POST(_req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requireTenant(tenant)
  if ('error' in t) return t.error
  if (!t.isSuperAdmin && (!t.role || !ROLES.has(t.role))) {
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

  const plan = prepararImportacionGhl({
    docs: lectura.docs,
    existentes: contractsRes.rows,
    contactos: contactsRes.rows,
  })
  const nuevos = plan.nuevas.map((n) => ({
    tenant_id: t.tenantId,
    contact_id: n.contactId,
    title: n.title,
    url: n.url,
    status: n.status,
    signed_at: n.signedAt,
    created_at: n.createdAt,
    signer_data: n.signerData,
  }))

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
        {
          error: `Error al guardar los contratos importados: ${error.message}`,
          importados,
          omitidos: plan.omitidos,
          sinContacto: plan.sinContacto,
          completo: false,
        },
        { status: 500 }
      )
    }
    importados += lote.length
  }
  if (importados < nuevos.length) completo = false

  return NextResponse.json({
    ok: true,
    completo,
    totalGhl: plan.totalActivos,
    importados,
    omitidos: plan.omitidos + (nuevos.length - importados),
    sinContacto: plan.sinContacto,
  })
}
