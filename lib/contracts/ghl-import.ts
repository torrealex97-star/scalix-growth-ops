// Mapeo de la API de Documents & Contracts de GoHighLevel (GET /proposals/document, Version v3)
// a filas de `contracts`. Se mantiene puro para probar el mapeo y la idempotencia sin red ni BD.
//
// Campos reales del contrato de GHL que condicionan el mapeo:
// - El documento no trae `url`; el enlace de firma vive en `recipients[].shareLink`.
// - Varios destinatarios pueden incluir al usuario remitente (`role: 'user'`) y al firmante
//   (`role: 'signer'`, `isPrimary`). El contrato debe vincularse al firmante, no al remitente.
// - La fecha de firma del destinatario es `signedDate`; `updatedAt` solo es el respaldo.
// - `status` es un array de estados (`draft`, `sent`, `viewed`, `completed`, `accepted`).
// - `total` puede llegar como número o como texto numérico.

export type GhlRecipient = {
  id?: string | null
  contactId?: string | null
  email?: string | null
  contactName?: string | null
  firstName?: string | null
  lastName?: string | null
  hasCompleted?: boolean | null
  role?: string | null
  isPrimary?: boolean | null
  shareLink?: string | null
  signedDate?: string | null
}

export type GhlDocument = {
  _id?: string | null
  documentId?: string | null
  name?: string | null
  status?: string | string[] | null
  deleted?: boolean | null
  createdAt?: string | null
  updatedAt?: string | null
  /** Compatibilidad por si GHL añade un enlace directo en el futuro; el contrato actual no lo trae. */
  url?: string | null
  recipients?: GhlRecipient[] | null
}

export type GhlResponse = { documents?: GhlDocument[]; total?: number | string | null }

const ROLES_IMPORTAR_GHL = new Set(['admin', 'director', 'manager'])

/** Permiso único para importar contratos de GHL: botón de la pantalla y API usan el mismo criterio. */
export function puedeImportarContratosGhl(isSuperAdmin: boolean, role: string | null | undefined): boolean {
  return isSuperAdmin || ROLES_IMPORTAR_GHL.has(role ?? '')
}

export type ContactoMin = { id: string; ghl_contact_id: string | null; email: string | null }
export type ContratoExistenteMin = { signer_data: unknown }

export type DocumentoGhlPreparado = {
  ghlDocumentId: string
  contactId: string | null
  title: string
  url: string | null
  status: 'pendiente' | 'enviado' | 'firmado'
  signedAt: string | null
  createdAt: string
  signerData: {
    source: 'ghl_import'
    ghl_document_id: string
    ghl_status: string[]
    ghl_updated_at: string | null
  }
}

export type PlanImportacionGhl = {
  totalActivos: number
  omitidos: number
  sinContacto: number
  nuevas: DocumentoGhlPreparado[]
}

export function estadosDocumento(d: GhlDocument): string[] {
  const raw = Array.isArray(d.status) ? d.status : d.status ? [d.status] : []
  return raw.map((s) => String(s).toLowerCase())
}

export function estadoContrato(d: GhlDocument): 'pendiente' | 'enviado' | 'firmado' {
  const s = estadosDocumento(d)
  if (s.some((x) => x === 'completed' || x === 'accepted')) return 'firmado'
  if (s.some((x) => x === 'sent' || x === 'viewed')) return 'enviado'
  return 'pendiente'
}

export function idDocumentoGhl(d: GhlDocument): string {
  return String(d.documentId || d._id || '').trim()
}

export function totalDocumentosGhl(body: GhlResponse): number | null {
  const raw = body.total
  if (typeof raw === 'number') return Number.isFinite(raw) && raw >= 0 ? raw : null
  if (typeof raw === 'string' && raw.trim()) {
    const n = Number(raw)
    return Number.isFinite(n) && n >= 0 ? n : null
  }
  return null
}

/** Prioriza al firmante primario; nunca elige antes al usuario remitente si hay un signer. */
export function elegirFirmante(d: GhlDocument): GhlRecipient | undefined {
  const recips = Array.isArray(d.recipients) ? d.recipients : []
  return (
    recips.find((r) => r.role === 'signer' && r.isPrimary) ??
    recips.find((r) => r.role === 'signer') ??
    recips.find((r) => r.isPrimary) ??
    recips.find((r) => r.hasCompleted) ??
    recips[0]
  )
}

function fechaIso(v: string | null | undefined): string | null {
  if (!v) return null
  const ms = Date.parse(v)
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null
}

function urlHttp(v: string | null | undefined): string | null {
  if (!v || !v.trim()) return null
  try {
    const u = new URL(v.trim())
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.toString() : null
  } catch {
    return null
  }
}

export function urlDocumentoGhl(d: GhlDocument, firma: GhlRecipient | undefined): string | null {
  return urlHttp(firma?.shareLink) ?? urlHttp(d.url)
}

export function firmaDocumentoGhl(d: GhlDocument): string | null {
  const recips = Array.isArray(d.recipients) ? d.recipients : []
  const fechas = recips
    .map((r) => fechaIso(r.signedDate))
    .filter((x): x is string => !!x)
    .sort()
  return fechas.at(-1) ?? fechaIso(d.updatedAt) ?? fechaIso(d.createdAt)
}

export function contactoFirmanteGhl(
  firma: GhlRecipient | undefined,
  porGhl: Map<string, string>,
  porEmail: Map<string, string>
): string | null {
  const ghl = String(firma?.id ?? firma?.contactId ?? '').trim()
  const email = firma?.email?.trim().toLowerCase() ?? ''
  return (ghl && porGhl.get(ghl)) || (email && porEmail.get(email)) || null
}

export function prepararImportacionGhl(params: {
  docs: GhlDocument[]
  existentes: ContratoExistenteMin[]
  contactos: ContactoMin[]
}): PlanImportacionGhl {
  const activos = params.docs.filter((d) => !d.deleted)
  const yaImportados = new Set<string>()
  for (const c of params.existentes) {
    const gid =
      c.signer_data && typeof c.signer_data === 'object'
        ? (c.signer_data as Record<string, unknown>).ghl_document_id
        : null
    if (typeof gid === 'string' && gid) yaImportados.add(gid)
  }
  const porGhl = new Map<string, string>()
  const porEmail = new Map<string, string>()
  for (const c of params.contactos) {
    if (c.ghl_contact_id) porGhl.set(c.ghl_contact_id, c.id)
    if (c.email) porEmail.set(c.email.toLowerCase(), c.id)
  }

  let omitidos = 0
  let sinContacto = 0
  const nuevas: DocumentoGhlPreparado[] = []
  for (const d of activos) {
    const gid = idDocumentoGhl(d)
    if (!gid) {
      omitidos++
      continue
    }
    if (yaImportados.has(gid)) {
      omitidos++
      continue
    }
    const firma = elegirFirmante(d)
    const contactId = contactoFirmanteGhl(firma, porGhl, porEmail)
    if (!contactId) sinContacto++
    const status = estadoContrato(d)
    const title =
      d.name?.trim() ||
      [firma?.contactName, firma?.firstName, firma?.lastName].filter(Boolean).join(' ').trim() ||
      `Contrato GHL ${gid}`
    nuevas.push({
      ghlDocumentId: gid,
      contactId,
      title,
      url: urlDocumentoGhl(d, firma),
      status,
      signedAt: status === 'firmado' ? firmaDocumentoGhl(d) : null,
      createdAt: fechaIso(d.createdAt) ?? new Date().toISOString(),
      signerData: {
        source: 'ghl_import',
        ghl_document_id: gid,
        ghl_status: estadosDocumento(d),
        ghl_updated_at: fechaIso(d.updatedAt),
      },
    })
    yaImportados.add(gid)
  }
  return { totalActivos: activos.length, omitidos, sinContacto, nuevas }
}
