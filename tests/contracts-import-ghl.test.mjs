import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import {
  contactoFirmanteGhl,
  elegirFirmante,
  estadoContrato,
  firmaDocumentoGhl,
  idDocumentoGhl,
  prepararImportacionGhl,
  puedeImportarContratosGhl,
  totalDocumentosGhl,
  urlDocumentoGhl,
} from '../lib/contracts/ghl-import.ts'

const firmante = {
  id: 'ghl-contact-1',
  email: 'alumna@example.com',
  contactName: 'Alumna Demo',
  firstName: 'Alumna',
  lastName: 'Demo',
  role: 'signer',
  isPrimary: true,
  hasCompleted: true,
  shareLink: 'https://api.leadconnectorhq.com/doc/demo',
  signedDate: '2026-12-01T10:00:00.000Z',
}

const documento = (extra = {}) => ({
  documentId: 'doc-1',
  _id: 'mongo-1',
  name: 'Contrato de alumna',
  status: ['completed'],
  deleted: false,
  createdAt: '2026-11-30T09:00:00.000Z',
  updatedAt: '2026-12-02T09:00:00.000Z',
  recipients: [firmante],
  ...extra,
})

test('mapea estados reales (array o texto) y prioriza accepted/completed', () => {
  assert.equal(estadoContrato(documento({ status: ['sent'] })), 'enviado')
  assert.equal(estadoContrato(documento({ status: ['viewed'] })), 'enviado')
  assert.equal(estadoContrato(documento({ status: ['accepted'] })), 'firmado')
  assert.equal(estadoContrato(documento({ status: 'completed' })), 'firmado')
  assert.equal(estadoContrato(documento({ status: ['draft'] })), 'pendiente')
})

test('elige al firmante y no al usuario remitente; enlaza por ghl_contact_id o email', () => {
  const remitente = { id: 'user-1', email: 'equipo@example.com', role: 'user', isPrimary: true }
  const doc = documento({ recipients: [remitente, firmante] })
  assert.equal(elegirFirmante(doc)?.id, 'ghl-contact-1')

  const porGhl = new Map([['ghl-contact-1', 'contact-local-1']])
  const porEmail = new Map([['alumna@example.com', 'contact-local-1']])
  assert.equal(contactoFirmanteGhl(firmante, porGhl, porEmail), 'contact-local-1')

  const porEmailSolo = new Map([['alumna@example.com', 'contact-local-email']])
  assert.equal(contactoFirmanteGhl(firmante, new Map(), porEmailSolo), 'contact-local-email')
  assert.equal(contactoFirmanteGhl(firmante, new Map(), new Map()), null)
})

test('usa shareLink como URL si es http(s) y descarta esquemas no seguros', () => {
  assert.equal(urlDocumentoGhl(documento(), firmante), 'https://api.leadconnectorhq.com/doc/demo')
  assert.equal(urlDocumentoGhl(documento(), { ...firmante, shareLink: 'javascript:alert(1)' }), null)
  assert.equal(
    urlDocumentoGhl(documento({ url: 'https://example.com/respaldo' }), undefined),
    'https://example.com/respaldo'
  )
})

test('usa signedDate del destinatario para signed_at antes que updatedAt', () => {
  assert.equal(firmaDocumentoGhl(documento()), '2026-12-01T10:00:00.000Z')
  assert.equal(
    firmaDocumentoGhl(documento({ recipients: [{ ...firmante, signedDate: null }] })),
    '2026-12-02T09:00:00.000Z'
  )
})

test('normaliza id y total cuando GHL devuelve tipos distintos', () => {
  assert.equal(idDocumentoGhl(documento()), 'doc-1')
  assert.equal(idDocumentoGhl(documento({ documentId: null })), 'mongo-1')
  assert.equal(idDocumentoGhl(documento({ documentId: null, _id: null })), '')
  assert.equal(totalDocumentosGhl({ total: 12 }), 12)
  assert.equal(totalDocumentosGhl({ total: '12' }), 12)
  assert.equal(totalDocumentosGhl({ total: 'no-numero' }), null)
  assert.equal(totalDocumentosGhl({}), null)
})

test('importación idempotente: primera pasada crea, repetir omite y solo añade lo nuevo', () => {
  const docs = [
    documento(),
    documento({
      documentId: 'doc-2',
      _id: 'mongo-2',
      name: 'Contrato por email',
      status: ['sent'],
      recipients: [
        { ...firmante, id: 'otro-id-ghl', email: 'OTRA@example.com', hasCompleted: false, signedDate: null },
      ],
    }),
    documento({ documentId: 'doc-borrado', deleted: true }),
  ]
  const contactos = [
    { id: 'contact-local-1', ghl_contact_id: 'ghl-contact-1', email: 'alumna@example.com' },
    { id: 'contact-local-2', ghl_contact_id: null, email: 'otra@example.com' },
  ]

  const primera = prepararImportacionGhl({ docs, existentes: [], contactos })
  assert.equal(primera.totalActivos, 2)
  assert.equal(primera.nuevas.length, 2)
  assert.equal(primera.omitidos, 0)
  assert.equal(primera.sinContacto, 0)

  const fila1 = primera.nuevas.find((n) => n.ghlDocumentId === 'doc-1')
  assert.equal(fila1.contactId, 'contact-local-1')
  assert.equal(fila1.status, 'firmado')
  assert.equal(fila1.signedAt, '2026-12-01T10:00:00.000Z')
  assert.equal(fila1.url, 'https://api.leadconnectorhq.com/doc/demo')
  assert.equal(fila1.signerData.ghl_document_id, 'doc-1')

  const fila2 = primera.nuevas.find((n) => n.ghlDocumentId === 'doc-2')
  assert.equal(fila2.contactId, 'contact-local-2')
  assert.equal(fila2.status, 'enviado')
  assert.equal(fila2.signedAt, null)

  const existentes = primera.nuevas.map((n) => ({ signer_data: n.signerData }))
  const repetida = prepararImportacionGhl({ docs, existentes, contactos })
  assert.equal(repetida.nuevas.length, 0)
  assert.equal(repetida.omitidos, 2)
  assert.equal(repetida.totalActivos, 2)

  const conNuevo = prepararImportacionGhl({
    docs: [...docs, documento({ documentId: 'doc-3', _id: 'mongo-3', name: 'Nuevo' })],
    existentes,
    contactos,
  })
  assert.equal(conNuevo.nuevas.length, 1)
  assert.equal(conNuevo.nuevas[0].ghlDocumentId, 'doc-3')
})

test('el permiso de importación es uno solo en API y pantalla: superadmin o liderazgo', () => {
  for (const rol of ['admin', 'director', 'manager']) {
    assert.equal(puedeImportarContratosGhl(false, rol), true, `debería permitir a ${rol}`)
  }
  assert.equal(puedeImportarContratosGhl(true, null), true, 'el superadmin puede sin rol funcional')
  assert.equal(puedeImportarContratosGhl(false, 'setter'), false)
  assert.equal(puedeImportarContratosGhl(false, null), false)

  const route = readFileSync('app/api/[tenant]/evergreen/contracts/import-ghl/route.ts', 'utf8')
  const page = readFileSync('app/[tenant]/contratos/page.tsx', 'utf8')
  assert.match(route, /puedeImportarContratosGhl\(t\.isSuperAdmin, t\.role\)/)
  assert.match(page, /puedeImportarContratosGhl\(sesion\.isSuperAdmin, sesion\.rol\)/)
})
