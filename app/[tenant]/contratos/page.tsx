'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { fetchAllRows } from '@/lib/supabase/paginate'
import { ExternalLink, Plus, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { formatDate } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import {
  Chips,
  Estado,
  FilaFicha,
  FilaVacia,
  MenuFila,
  Persona,
  Tabla,
  useFicha,
  type Tono,
} from '@/components/cobros/tabla'
import { Aviso, Plegado, PrimerPaso } from '@/components/marketing/graficas'
import { SearchBox, normalizeText } from '@/components/ui/search-box'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AttachSignedContractButton } from '@/components/contracts/AttachSignedContractButton'
import { SignedContractPdfButton } from '@/components/contracts/SignedContractPdfButton'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'
import { puedeImportarContratosGhl } from '@/lib/contracts/ghl-import'

const STATUSES = [
  { value: 'pendiente', label: 'Pendiente' },
  { value: 'enviado', label: 'Enviado' },
  { value: 'firmado', label: 'Firmado' },
] as const

const TONO_ESTADO: Record<string, Tono> = { pendiente: 'ambar', enviado: 'marca', firmado: 'verde' }
type Filtro = 'todos' | (typeof STATUSES)[number]['value']

type Contact = { id: string; full_name: string }

type Contract = {
  id: string
  sale_id: string | null
  contact_id: string | null
  title: string
  url: string | null
  signed_pdf_url?: string | null
  status: string
  signed_at: string | null
  notes: string | null
  created_by: string | null
  created_at: string
  contacts: { full_name: string } | null
  sales: { id: string } | null
}

export default function ContratosPage() {
  const tenantId = useTenantId()
  const tenant = useTenant()
  const sesion = useSesion()
  const [contracts, setContracts] = useState<Contract[]>([])
  const [contacts, setContacts] = useState<Contact[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)
  const [q, setQ] = useState('')
  const [filtro, setFiltro] = useState<Filtro>('todos')
  const [creando, setCreando] = useState(false)
  const ficha = useFicha()
  const [showNew, setShowNew] = useState(false)
  const [nc, setNc] = useState({ contact_id: '', title: '', url: '', status: 'pendiente' })
  const [importing, setImporting] = useState(false)
  const puedeImportar = !!sesion && puedeImportarContratosGhl(sesion.isSuperAdmin, sesion.rol)

  // Estable entre renders: el efecto lo recarga solo si cambia la subcuenta.
  const load = useCallback(async () => {
    const supabase = createClient()
    const [cRes, contactsRes] = await Promise.all([
      // Por páginas: la base corta cada lectura en 1.000 filas sin avisar.
      fetchAllRows<Contract>(() =>
        supabase
          .from('contracts')
          .select('*, contacts(full_name), sales(id)')
          .eq('tenant_id', tenantId)
          // Los de equipo son confidenciales y tienen su propia pantalla (Contratos de equipo).
          .neq('kind', 'equipo')
          .order('created_at', { ascending: false })
          .order('id')
      ),
      fetchAllRows<Contact>(() =>
        supabase.from('contacts').select('id, full_name').eq('tenant_id', tenantId).order('full_name').order('id')
      ),
    ])
    // Un fallo de lectura no es «no hay contratos»: se dice y se conserva lo que ya se veía.
    setError(!!cRes.error)
    if (!cRes.error) setContracts(cRes.rows)
    setContacts(contactsRes.rows)
    setLoading(false)
  }, [tenantId])
  useEffect(() => {
    load()
  }, [load])

  const updateStatus = async (id: string, status: string) => {
    const supabase = createClient()
    const payload: Record<string, unknown> = { status }
    if (status === 'firmado') payload.signed_at = new Date().toISOString()
    // Sin permiso la base no da error, simplemente no cambia nada: se comprueba que volvió la fila.
    const { data, error } = await supabase.from('contracts').update(payload).eq('id', id).select('id')
    if (error || !data?.length) {
      toast.error('No se ha podido cambiar el estado')
      return
    }
    toast.success(
      `Marcado como ${status}`,
      status === 'enviado' ? { description: 'La app no lo envía: hazlo desde tu herramienta de firma.' } : undefined
    )
    load()
  }

  const create = async () => {
    if (!nc.title.trim()) {
      toast.error('Pon un título')
      return
    }
    if (creando) return
    setCreando(true)
    const supabase = createClient()
    const { error } = await supabase.from('contracts').insert({
      tenant_id: tenantId,
      contact_id: nc.contact_id || null,
      title: nc.title.trim(),
      url: nc.url || null,
      status: nc.status,
      created_by: sesion?.userId ?? null,
    })
    setCreando(false)
    if (error) {
      toast.error('Error al crear', { description: error.message })
      return
    }
    toast.success('Contrato creado')
    setShowNew(false)
    setNc({ contact_id: '', title: '', url: '', status: 'pendiente' })
    load()
  }

  const importFromGhl = async () => {
    setImporting(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/contracts/import-ghl`, { method: 'POST' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error('No se pudo importar de GHL', { description: body?.error })
        return
      }
      toast.success(`Contratos importados: ${body.importados}`, {
        description: `${body.omitidos} ya estaban · ${body.sinContacto} sin contacto vinculado${
          body.completo === false ? ' · lectura parcial de GHL' : ''
        }`,
      })
      load()
    } catch (e) {
      toast.error('No se pudo importar de GHL', {
        description: e instanceof Error ? e.message : undefined,
      })
    } finally {
      setImporting(false)
    }
  }

  const cuantos = (f: Filtro) => (f === 'todos' ? contracts.length : contracts.filter((c) => c.status === f).length)
  const nq = normalizeText(q.trim())
  const filtered = contracts.filter(
    (c) =>
      (filtro === 'todos' || c.status === filtro) &&
      (!nq || normalizeText(c.contacts?.full_name || '').includes(nq) || normalizeText(c.title || '').includes(nq))
  )

  return (
    <div className="p-6 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Contratos</h1>
          <p className="mt-1 text-sm text-muted-foreground">Qué alumnos han firmado y a quién hay que reclamárselo</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {puedeImportar && (
            <Button variant="outline" onClick={importFromGhl} disabled={importing}>
              <RefreshCw className={importing ? 'animate-spin' : ''} />
              {importing ? 'Importando…' : 'Importar de GHL'}
            </Button>
          )}
          <Button onClick={() => setShowNew(true)}>
            <Plus /> Añadir contrato
          </Button>
        </div>
      </div>

      {error && (
        <div role="alert">
          <Aviso
            titulo="No se han podido cargar los contratos"
            accion={
              <Button variant="outline" onClick={() => void load()}>
                Reintentar
              </Button>
            }
          >
            {contracts.length ? 'Ves lo último que se cargó.' : 'Puede haber contratos aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-64" />
      ) : contracts.length === 0 ? (
        !error && (
          <PrimerPaso titulo="Todavía no hay contratos">
            Se crean solos al registrar una venta con plantilla. También puedes añadir aquí uno que ya tengas.
          </PrimerPaso>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <SearchBox
              value={q}
              onChange={setQ}
              placeholder="Cliente o título…"
              className="w-full sm:w-72"
              ariaLabel="Buscar contratos"
            />
            <Chips
              etiqueta="Estado"
              valor={filtro}
              onCambio={setFiltro}
              opciones={[
                { key: 'todos' as Filtro, label: 'Todos', n: cuantos('todos') },
                ...STATUSES.map((x) => ({ key: x.value as Filtro, label: x.label, n: cuantos(x.value) })),
              ]}
            />
          </div>
          <Tabla columnas={['Cliente', 'Estado', 'Creado', 'Firmado', '']} minimo="min-w-[720px]">
            {!filtered.length && <FilaVacia columnas={5}>Ningún contrato coincide con la búsqueda.</FilaVacia>}
            {filtered.map((c) => {
              const href = ficha(c.contact_id)
              const firmado = c.status === 'firmado'
              return (
                <FilaFicha key={c.id} href={href}>
                  <td className="max-w-80 p-3">
                    <Persona href={href} nombre={c.contacts?.full_name || 'Sin cliente'} detalle={c.title} />
                  </td>
                  <td className="p-3">
                    <Estado tono={TONO_ESTADO[c.status] ?? 'gris'}>
                      {STATUSES.find((x) => x.value === c.status)?.label ?? c.status}
                    </Estado>
                  </td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">{formatDate(c.created_at)}</td>
                  <td className="whitespace-nowrap p-3 text-muted-foreground">
                    {firmado && c.signed_at ? formatDate(c.signed_at) : '—'}
                  </td>
                  <td className="p-3">
                    <div className="flex items-center justify-end gap-2">
                      {!firmado ? (
                        <AttachSignedContractButton tenant={tenant} contractId={c.id} onDone={load} />
                      ) : c.signed_pdf_url ? (
                        <SignedContractPdfButton tenant={tenant} contractId={c.id} label="Ver contrato" />
                      ) : c.url ? (
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 whitespace-nowrap text-brand-400 hover:underline"
                        >
                          Ver contrato <ExternalLink className="h-3 w-3" aria-hidden />
                        </a>
                      ) : null}
                      <MenuFila
                        etiqueta={`Acciones del contrato de ${c.contacts?.full_name || c.title}`}
                        acciones={[
                          !firmado &&
                            !!c.url && {
                              texto: 'Abrir el documento',
                              onClick: () => window.open(c.url!, '_blank', 'noopener,noreferrer'),
                            },
                          !!c.sale_id && { texto: 'Ver la venta', href: `/${tenant}/ventas/registro/${c.sale_id}` },
                          ...STATUSES.filter((x) => x.value !== c.status).map((x) => ({
                            texto: `Marcar como ${x.label.toLowerCase()}`,
                            onClick: () => void updateStatus(c.id, x.value),
                          })),
                        ]}
                      />
                    </div>
                  </td>
                </FilaFicha>
              )
            })}
          </Tabla>
        </>
      )}

      {puedeImportar && (
        <Plegado titulo="Conectar una herramienta de firma" resumen="Para que se marquen solos">
          <div className="space-y-2 p-4 text-sm text-muted-foreground">
            <p>Cuando alguien firme, tu herramienta avisa a esta dirección y el contrato pasa a «Firmado».</p>
            <p className="break-all">
              <code className="rounded bg-muted px-1.5 py-0.5 text-xs text-foreground">
                {typeof window !== 'undefined' ? window.location.origin : ''}/api/{tenant}/evergreen/webhooks/contract
              </code>
            </p>
            <p className="text-xs">
              Método <code className="text-foreground">POST</code>, cabecera{' '}
              <code className="text-foreground">x-ghl-secret</code>. En el cuerpo: <code>contractId</code>,{' '}
              <code>saleId</code> o <code>email</code>, y <code>signedUrl</code>.
            </p>
          </div>
        </Plegado>
      )}

      {showNew && (
        <Dialog open={showNew} onOpenChange={setShowNew}>
          <DialogContent className="w-full max-w-md gap-3">
            <DialogHeader>
              <DialogTitle>Nuevo contrato</DialogTitle>
            </DialogHeader>
            <select
              value={nc.contact_id}
              onChange={(e) => setNc({ ...nc, contact_id: e.target.value })}
              className={cls}
            >
              <option value="">— sin alumno —</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.full_name}
                </option>
              ))}
            </select>
            <input
              value={nc.title}
              onChange={(e) => setNc({ ...nc, title: e.target.value })}
              placeholder="Título del contrato"
              className={cls}
            />
            <input
              value={nc.url}
              onChange={(e) => setNc({ ...nc, url: e.target.value })}
              placeholder="Enlace (Drive, DocuSign, etc.)"
              className={cls}
            />
            <select value={nc.status} onChange={(e) => setNc({ ...nc, status: e.target.value })} className={cls}>
              {STATUSES.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
                </option>
              ))}
            </select>
            <div className="flex justify-end gap-2 pt-1">
              <Button variant="ghost" onClick={() => setShowNew(false)}>
                Cancelar
              </Button>
              <Button onClick={create} disabled={creando}>
                {creando ? 'Creando…' : 'Crear'}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  )
}

const cls =
  'w-full bg-muted border border-border rounded-lg p-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-brand-500'
