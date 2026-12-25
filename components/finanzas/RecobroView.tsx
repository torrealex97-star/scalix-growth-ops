'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Skeleton } from '@/components/ui/skeleton'
import { useTenant } from '@/lib/tenant-context'
import { formatCurrency, formatDate } from '@/lib/utils'
import { AlertTriangle, Building2, CheckCircle2, Download, FileUp, Mail, Plus, RefreshCw } from 'lucide-react'
import { ETIQUETA_ESTADO, type EstadoCaso } from '@/lib/recovery/casos'
import type { CasoRecobro, DatosRecobro, RespuestaImportacion } from '@/lib/recovery/servidor'
import { TablaLista } from '@/components/ui/tabla-movil'

const ESTADO_BADGE: Record<EstadoCaso, string> = {
  borrador: 'bg-muted/50 text-muted-foreground border-border/40',
  revisado: 'bg-brand-500/15 text-brand-300 border-brand-500/30',
  enviado: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  en_recobro: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  recuperado: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
  cerrado: 'bg-muted/40 text-muted-foreground border-border/40',
  devuelto: 'bg-red-500/15 text-red-300 border-red-500/30',
}

const CANAL_ETIQUETA: Record<string, string> = { csv: 'CSV', email: 'Correo', api: 'API' }

export function RecobroView() {
  const tenant = useTenant()
  const [data, setData] = useState<DatosRecobro | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  // Formulario de agencia
  const [nombreAgencia, setNombreAgencia] = useState('')
  const [canalAgencia, setCanalAgencia] = useState('csv')
  const [emailAgencia, setEmailAgencia] = useState('')
  const [comisionAgencia, setComisionAgencia] = useState('')
  const [apiUrl, setApiUrl] = useState('')
  const [apiToken, setApiToken] = useState('')
  const [apiExportPath, setApiExportPath] = useState('')
  const [apiStatusPath, setApiStatusPath] = useState('')

  // Agencia para crear casos y agencia a la que se exporta (nunca se mezclan agencias en un CSV).
  const [agenciaNueva, setAgenciaNueva] = useState('')
  const [agenciaExport, setAgenciaExport] = useState('')
  // Casos revisados: el envío y el resultado se hacen por CSV.

  // Importación
  const [csvTexto, setCsvTexto] = useState('')
  const [preview, setPreview] = useState<RespuestaImportacion | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const api = useCallback((path: string) => `/api/${tenant}/evergreen/collections/recovery${path}`, [tenant])

  const cargar = useCallback(async () => {
    setError(null)
    try {
      const res = await fetch(api(''), { cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body?.error || `Error ${res.status}`)
      setData(body as DatosRecobro)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar el recobro.')
    } finally {
      setLoading(false)
    }
  }, [api])

  useEffect(() => {
    cargar()
  }, [cargar])

  async function post(path: string, body: Record<string, unknown>) {
    const res = await fetch(api(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(json?.error || `Error ${res.status}`)
    return json
  }

  async function ejecutar(id: string, fn: () => Promise<void>) {
    setBusy(id)
    try {
      await fn()
    } catch (e) {
      toast.error('No se pudo completar la acción', { description: e instanceof Error ? e.message : String(e) })
    } finally {
      setBusy(null)
    }
  }

  const agenciasActivas = useMemo(() => (data?.agencias ?? []).filter((a) => a.activa), [data])
  const agenciaParaCrear = agenciasActivas.some((a) => a.id === agenciaNueva)
    ? agenciaNueva
    : (agenciasActivas[0]?.id ?? '')
  const agenciaParaExportar = agenciasActivas.some((a) => a.id === agenciaExport)
    ? agenciaExport
    : (agenciasActivas[0]?.id ?? '')
  const kpis = useMemo(() => {
    const casos = data?.casos ?? []
    const abiertos = casos.filter((c) => !['recuperado', 'cerrado', 'devuelto'].includes(c.estado))
    return {
      elegible: (data?.elegibles ?? []).reduce((s, e) => s + e.vencida, 0),
      abiertos: abiertos.length,
      recuperados: casos.filter((c) => c.estado === 'recuperado').length,
      revisados: casos.filter((c) => c.estado === 'revisado').length,
    }
  }, [data])

  const casos = useMemo(() => data?.casos ?? [], [data])
  const elegibles = useMemo(() => data?.elegibles ?? [], [data])
  const revisadosParaExportar = useMemo(
    () => casos.filter((c) => c.estado === 'revisado' && c.agencia?.id === agenciaParaExportar),
    [casos, agenciaParaExportar]
  )
  const agenciaSeleccionada = agenciasActivas.find((a) => a.id === agenciaParaExportar) ?? null

  async function crearAgencia(e: React.FormEvent) {
    e.preventDefault()
    await ejecutar('agencia', async () => {
      await post('/agencies', {
        nombre: nombreAgencia,
        canal: canalAgencia,
        emailReporte: emailAgencia,
        comisionPorcentaje: comisionAgencia,
        apiUrl,
        apiToken,
        apiExportPath,
        apiStatusPath,
      })
      toast.success('Agencia creada')
      setNombreAgencia('')
      setCanalAgencia('csv')
      setEmailAgencia('')
      setComisionAgencia('')
      setApiUrl('')
      setApiToken('')
      setApiExportPath('')
      setApiStatusPath('')
      await cargar()
    })
  }

  async function crearCaso(saleId: string) {
    await ejecutar(`crear-${saleId}`, async () => {
      await post('/cases', { accion: 'crear', saleId, agencyId: agenciaParaCrear })
      toast.success('Caso creado en borrador')
      await cargar()
    })
  }

  async function accionCaso(c: CasoRecobro, accion: 'revisar' | 'cerrar') {
    if (accion === 'cerrar' && !window.confirm(`¿Cerrar el caso de ${c.contacto.nombre} sin pasar por la agencia?`))
      return
    await ejecutar(`${accion}-${c.id}`, async () => {
      await post('/cases', { accion, caseId: c.id })
      toast.success(accion === 'revisar' ? 'Caso marcado como revisado' : 'Caso cerrado')
      await cargar()
    })
  }

  async function accionAcceso(c: CasoRecobro, accion: 'pausar_acceso' | 'restaurar_acceso') {
    await ejecutar(`${accion}-${c.id}`, async () => {
      const res = (await post('/cases', { accion, caseId: c.id })) as {
        estado: string
        aviso?: string | null
      }
      toast.success(accion === 'pausar_acceso' ? 'Acceso al curso pausado' : 'Acceso al curso restaurado')
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  async function enviarCorreo() {
    if (!agenciaSeleccionada || agenciaSeleccionada.canal !== 'email') return
    await ejecutar('correo', async () => {
      const res = (await post('/email', { agencyId: agenciaSeleccionada.id })) as {
        casos: number
        aviso: string | null
      }
      toast.success(`Informe enviado a ${agenciaSeleccionada.nombre} (${res.casos} caso${res.casos === 1 ? '' : 's'})`)
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  async function exportarApi() {
    if (!agenciaSeleccionada || agenciaSeleccionada.canal !== 'api') return
    await ejecutar('api-export', async () => {
      const res = (await post('/api', { accion: 'exportar', agencyId: agenciaSeleccionada.id })) as {
        aceptados: number
        rechazados: number
        aviso: string | null
      }
      toast.success(
        `${res.aceptados} caso${res.aceptados === 1 ? '' : 's'} exportado${res.aceptados === 1 ? '' : 's'} por API`
      )
      if (res.rechazados > 0)
        toast.warning(
          `${res.rechazados} caso${res.rechazados === 1 ? '' : 's'} rechazado${res.rechazados === 1 ? '' : 's'} y devuelto${res.rechazados === 1 ? '' : 's'} a revisado`
        )
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  async function sincronizarApi() {
    if (!agenciaSeleccionada || agenciaSeleccionada.canal !== 'api') return
    await ejecutar('api-sync', async () => {
      const res = (await post('/api', { accion: 'sincronizar', agencyId: agenciaSeleccionada.id })) as {
        recibidos: number
        aplicados: number
        errores: number
        aviso: string | null
      }
      toast.success(
        `Sincronización: ${res.recibidos} respuesta${res.recibidos === 1 ? '' : 's'}, ${res.aplicados} caso${res.aplicados === 1 ? '' : 's'} actualizado${res.aplicados === 1 ? '' : 's'}`
      )
      if (res.errores > 0) toast.warning(`${res.errores} fila${res.errores === 1 ? '' : 's'} con error no se aplicó`)
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  async function exportar() {
    await ejecutar('exportar', async () => {
      const res = (await post('/export', { agencyId: agenciaParaExportar })) as {
        csv: string
        filename: string
        casos: number
        aviso: string | null
      }
      const blob = new Blob([res.csv], { type: 'text/csv;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = res.filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast.success(
        `${res.casos} caso${res.casos === 1 ? '' : 's'} exportado${res.casos === 1 ? '' : 's'} y marcados como enviados`
      )
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  async function leerArchivo(file: File) {
    try {
      const texto = await file.text()
      setCsvTexto(texto)
      setPreview(null)
    } catch (e) {
      toast.error('No se pudo leer el archivo', { description: e instanceof Error ? e.message : String(e) })
    }
  }

  async function vistaPrevia() {
    await ejecutar('preview', async () => {
      const res = (await post('/import', { csv: csvTexto, aplicar: false })) as RespuestaImportacion
      setPreview(res)
    })
  }

  async function aplicarImportacion() {
    await ejecutar('aplicar', async () => {
      const res = (await post('/import', { csv: csvTexto, aplicar: true })) as RespuestaImportacion
      setPreview(res)
      toast.success(
        `${res.aplicados} caso${res.aplicados === 1 ? '' : 's'} actualizado${res.aplicados === 1 ? '' : 's'}`
      )
      if (res.aviso) toast.warning('Aviso', { description: res.aviso })
      await cargar()
    })
  }

  const filasAplicables = preview?.filas.filter((f) => !f.error && !f.sinCambio).length ?? 0

  if (loading) {
    return (
      <div className="p-6 space-y-4" aria-busy="true">
        <Skeleton className="h-8 w-56" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-24" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    )
  }

  if (error) {
    return (
      <div className="p-6">
        <div className="bg-red-500/10 border border-red-500/30 rounded-lg p-6 text-center space-y-3">
          <AlertTriangle className="w-6 h-6 text-red-400 mx-auto" />
          <p className="text-sm text-foreground">No se pudo cargar la pantalla de recobro.</p>
          <p className="text-xs text-muted-foreground">{error}</p>
          <button
            type="button"
            onClick={() => {
              setLoading(true)
              cargar()
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90"
          >
            <RefreshCw className="w-4 h-4" /> Reintentar
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="p-6 space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground flex items-center gap-2">
          <Building2 className="w-6 h-6 text-brand-400" /> Recobro con agencias
        </h1>
        <p className="text-muted-foreground text-sm mt-1">
          Deuda vencida cedida a una o varias empresas de recobro. Funciona con CSV desde el primer día; correo y API se
          añaden por agencia.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-card/50 border border-border rounded-lg p-4">
          <p className="text-xs text-muted-foreground">Deuda vencida elegible</p>
          <p className="text-2xl font-bold text-orange-400 mt-1">{formatCurrency(kpis.elegible)}</p>
        </div>
        <div className="bg-card/50 border border-border rounded-lg p-4">
          <p className="text-xs text-muted-foreground">Casos abiertos</p>
          <p className="text-2xl font-bold text-foreground mt-1">{kpis.abiertos}</p>
        </div>
        <div className="bg-card/50 border border-border rounded-lg p-4">
          <p className="text-xs text-muted-foreground">Revisados por enviar</p>
          <p className="text-2xl font-bold text-brand-400 mt-1">{kpis.revisados}</p>
        </div>
        <div className="bg-card/50 border border-border rounded-lg p-4">
          <p className="text-xs text-muted-foreground">Recuperados</p>
          <p className="text-2xl font-bold text-emerald-400 mt-1">{kpis.recuperados}</p>
        </div>
      </div>

      {/* Agencias */}
      <section className="bg-card/50 border border-border rounded-lg p-4 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">Empresas de recobro</h2>
          <p className="text-xs text-muted-foreground mt-0.5">Cada agencia elige su canal: CSV, correo o API.</p>
        </div>
        {data && data.agencias.length > 0 ? (
          <div className="overflow-x-auto">
            <TablaLista className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase tracking-wide">
                  <th className="px-3 py-2 font-medium">Nombre</th>
                  <th className="px-3 py-2 font-medium">Canal</th>
                  <th className="px-3 py-2 font-medium">Correo de reporte</th>
                  <th className="px-3 py-2 font-medium">Comisión</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                </tr>
              </thead>
              <tbody>
                {data.agencias.map((a) => (
                  <tr key={a.id} className="border-b border-border/50 last:border-0">
                    <td className="px-3 py-2 font-medium text-foreground">{a.nombre}</td>
                    <td className="px-3 py-2 text-muted-foreground">{CANAL_ETIQUETA[a.canal] ?? a.canal}</td>
                    <td className="px-3 py-2 text-muted-foreground">{a.email_reporte ?? '—'}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {a.comision_porcentaje > 0 ? `${a.comision_porcentaje}%` : '—'}
                    </td>
                    <td className="px-3 py-2">
                      <span
                        className={`text-3xs font-semibold px-2 py-0.5 rounded border ${
                          a.activa
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                            : 'bg-muted/40 text-muted-foreground border-border/40'
                        }`}
                      >
                        {a.activa ? 'ACTIVA' : 'INACTIVA'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TablaLista>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            Todavía no hay agencias. Crea la primera para poder preparar casos.
          </p>
        )}
        <form onSubmit={crearAgencia} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <div>
            <label htmlFor="agencia-nombre" className="block text-xs text-muted-foreground mb-1">
              Nombre
            </label>
            <input
              id="agencia-nombre"
              value={nombreAgencia}
              onChange={(e) => setNombreAgencia(e.target.value)}
              maxLength={80}
              required
              placeholder="Nombre de la agencia"
              className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
            />
          </div>
          <div>
            <label htmlFor="agencia-canal" className="block text-xs text-muted-foreground mb-1">
              Canal
            </label>
            <select
              id="agencia-canal"
              value={canalAgencia}
              onChange={(e) => setCanalAgencia(e.target.value)}
              className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
            >
              <option value="csv">CSV</option>
              <option value="email">Correo</option>
              <option value="api">API</option>
            </select>
          </div>
          <div>
            <label htmlFor="agencia-email" className="block text-xs text-muted-foreground mb-1">
              Correo de reporte (opcional)
            </label>
            <input
              id="agencia-email"
              type="email"
              value={emailAgencia}
              onChange={(e) => setEmailAgencia(e.target.value)}
              required={canalAgencia === 'email'}
              placeholder="recobros@agencia.com"
              className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
            />
          </div>
          <div>
            <label htmlFor="agencia-comision" className="block text-xs text-muted-foreground mb-1">
              Comisión de la agencia (%) — opcional
            </label>
            <input
              id="agencia-comision"
              type="number"
              min={0}
              max={100}
              step={0.01}
              inputMode="decimal"
              value={comisionAgencia}
              onChange={(e) => setComisionAgencia(e.target.value)}
              placeholder="0"
              className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
            />
          </div>
          {canalAgencia === 'api' && (
            <>
              <div>
                <label htmlFor="agencia-api-url" className="block text-xs text-muted-foreground mb-1">
                  URL base de la API
                </label>
                <input
                  id="agencia-api-url"
                  type="url"
                  value={apiUrl}
                  onChange={(e) => setApiUrl(e.target.value)}
                  required={canalAgencia === 'api'}
                  placeholder="https://api.agencia.com"
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
                />
              </div>
              <div>
                <label htmlFor="agencia-api-token" className="block text-xs text-muted-foreground mb-1">
                  Token (opcional, se guarda cifrado)
                </label>
                <input
                  id="agencia-api-token"
                  type="password"
                  autoComplete="off"
                  value={apiToken}
                  onChange={(e) => setApiToken(e.target.value)}
                  placeholder="Se envía como Bearer"
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
                />
              </div>
              <div>
                <label htmlFor="agencia-api-export" className="block text-xs text-muted-foreground mb-1">
                  Ruta de exportación
                </label>
                <input
                  id="agencia-api-export"
                  value={apiExportPath}
                  onChange={(e) => setApiExportPath(e.target.value)}
                  placeholder="/export"
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
                />
              </div>
              <div>
                <label htmlFor="agencia-api-status" className="block text-xs text-muted-foreground mb-1">
                  Ruta de estado
                </label>
                <input
                  id="agencia-api-status"
                  value={apiStatusPath}
                  onChange={(e) => setApiStatusPath(e.target.value)}
                  placeholder="/status"
                  className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
                />
              </div>
            </>
          )}
          <button
            type="submit"
            disabled={busy === 'agencia'}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Plus className="w-4 h-4" /> Añadir agencia
          </button>
        </form>
      </section>

      {/* Deudas elegibles */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Deudas vencidas elegibles</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Solo cuotas vencidas sin caso abierto. Se excluye la monitorización de SeQura (la gestiona la financiera).
            </p>
          </div>
          {agenciasActivas.length > 0 && (
            <label className="text-xs text-muted-foreground flex items-center gap-2">
              Agencia para nuevos casos
              <select
                value={agenciaParaCrear}
                onChange={(e) => setAgenciaNueva(e.target.value)}
                className="px-2 py-1.5 text-base sm:text-sm rounded-md bg-background border border-border text-foreground"
              >
                {agenciasActivas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {agenciasActivas.length === 0 ? (
          <div className="bg-card/50 border border-border rounded-lg p-6 text-center text-sm text-muted-foreground">
            Crea una agencia activa para preparar casos de recobro.
          </div>
        ) : elegibles.length === 0 ? (
          <div className="bg-card/50 border border-border rounded-lg p-10 text-center">
            <CheckCircle2 className="w-6 h-6 text-emerald-400 mx-auto mb-2" />
            <p className="text-muted-foreground text-sm">No hay deudas vencidas sin caso abierto.</p>
          </div>
        ) : (
          <div className="bg-card/50 border border-border rounded-lg overflow-x-auto">
            <TablaLista className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase tracking-wide">
                  <th className="px-4 py-3 font-medium">Contacto</th>
                  <th className="px-4 py-3 font-medium">Producto</th>
                  <th className="px-4 py-3 font-medium">Deuda vencida</th>
                  <th className="px-4 py-3 font-medium">Deuda futura</th>
                  <th className="px-4 py-3 font-medium">Vencimiento más antiguo</th>
                  <th className="px-4 py-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {elegibles.map((e) => (
                  <tr key={e.saleId} className="border-b border-border/50 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{e.contactoNombre}</p>
                      <p className="text-xs text-muted-foreground">
                        {e.contactoEmail ?? 'Sin email'}
                        {e.contactoTelefono ? ` · ${e.contactoTelefono}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{e.producto ?? '—'}</td>
                    <td className="px-4 py-3 font-semibold text-orange-400">{formatCurrency(e.vencida)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatCurrency(e.futura)}</td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {e.vencimientoMasAntiguo ? formatDate(e.vencimientoMasAntiguo) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => crearCaso(e.saleId)}
                        disabled={busy === `crear-${e.saleId}` || !agenciaParaCrear}
                        className="px-2.5 py-1.5 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                      >
                        Crear caso
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TablaLista>
          </div>
        )}
      </section>

      {/* Casos */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Casos de recobro</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Borrador → Revisado → Enviado. La agencia devuelve los resultados por CSV o por API, según su canal.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-xs text-muted-foreground flex items-center gap-2">
              Agencia de destino
              <select
                value={agenciaParaExportar}
                onChange={(e) => setAgenciaExport(e.target.value)}
                disabled={agenciasActivas.length === 0}
                className="px-2 py-1.5 text-base sm:text-sm rounded-md bg-background border border-border text-foreground disabled:opacity-50"
              >
                {agenciasActivas.length === 0 && <option value="">Sin agencias activas</option>}
                {agenciasActivas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.nombre}
                  </option>
                ))}
              </select>
            </label>
            {agenciaSeleccionada?.canal === 'email' && (
              <button
                type="button"
                onClick={enviarCorreo}
                disabled={busy === 'correo' || revisadosParaExportar.length === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                <Mail className="w-4 h-4" /> Enviar por correo ({revisadosParaExportar.length})
              </button>
            )}
            {agenciaSeleccionada?.canal === 'api' && (
              <>
                <button
                  type="button"
                  onClick={exportarApi}
                  title="Envía los casos revisados a la API de la agencia"
                  disabled={busy === 'api-export' || revisadosParaExportar.length === 0}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                >
                  <Download className="w-4 h-4" /> Exportar por API ({revisadosParaExportar.length})
                </button>
                <button
                  type="button"
                  onClick={sincronizarApi}
                  title="Pide a la API el estado de los casos abiertos"
                  disabled={busy === 'api-sync'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md border border-border text-foreground hover:bg-muted/30 disabled:opacity-50"
                >
                  <RefreshCw className="w-4 h-4" /> Sincronizar estado
                </button>
              </>
            )}
            {agenciaSeleccionada?.canal !== 'api' && (
              <button
                type="button"
                onClick={exportar}
                title="Descarga el CSV y marca los casos revisados como enviados"
                disabled={busy === 'exportar' || revisadosParaExportar.length === 0 || !agenciaParaExportar}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-sm rounded-md border border-border text-foreground hover:bg-muted/30 disabled:opacity-50"
              >
                <Download className="w-4 h-4" /> Exportar CSV ({revisadosParaExportar.length})
              </button>
            )}
          </div>
        </div>
        {casos.length === 0 ? (
          <div className="bg-card/50 border border-border rounded-lg p-10 text-center">
            <p className="text-muted-foreground text-sm">Sin casos de recobro todavía.</p>
          </div>
        ) : (
          <div className="bg-card/50 border border-border rounded-lg overflow-x-auto">
            <TablaLista className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase tracking-wide">
                  <th className="px-4 py-3 font-medium">Contacto</th>
                  <th className="px-4 py-3 font-medium">Producto</th>
                  <th className="px-4 py-3 font-medium">Deuda vencida</th>
                  <th className="px-4 py-3 font-medium">Futura</th>
                  <th className="px-4 py-3 font-medium">Agencia</th>
                  <th className="px-4 py-3 font-medium">Estado</th>
                  <th className="px-4 py-3 font-medium">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {casos.map((c) => (
                  <tr key={c.id} className="border-b border-border/50 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-medium text-foreground">{c.contacto.nombre}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.contacto.email ?? 'Sin email'}
                        {c.contacto.telefono ? ` · ${c.contacto.telefono}` : ''}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{c.producto ?? '—'}</td>
                    <td className="px-4 py-3">
                      <span className="font-semibold text-foreground">{formatCurrency(c.deuda_vencida)}</span>
                      {c.importe_recuperado !== null && (
                        <p className="text-xs text-emerald-400">Recuperado: {formatCurrency(c.importe_recuperado)}</p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{formatCurrency(c.deuda_futura)}</td>
                    <td className="px-4 py-3 text-muted-foreground">{c.agencia?.nombre ?? '—'}</td>
                    <td className="px-4 py-3">
                      <span className={`text-3xs font-semibold px-2 py-0.5 rounded border ${ESTADO_BADGE[c.estado]}`}>
                        {ETIQUETA_ESTADO[c.estado].toUpperCase()}
                      </span>
                      {c.collection_id && <p className="text-3xs text-emerald-400 mt-1">Cobro registrado</p>}
                      {c.agency_expense_id && <p className="text-3xs text-muted-foreground">Comisión en gastos</p>}
                      {c.access_paused_at && !c.access_restored_at && (
                        <p className="text-3xs text-amber-400">Acceso pausado</p>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1.5">
                        {c.estado === 'borrador' && (
                          <button
                            type="button"
                            onClick={() => accionCaso(c, 'revisar')}
                            disabled={busy === `revisar-${c.id}`}
                            className="px-2.5 py-1.5 text-xs rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                          >
                            Revisar
                          </button>
                        )}
                        {!['recuperado', 'cerrado', 'devuelto'].includes(c.estado) && (
                          <button
                            type="button"
                            onClick={() => accionCaso(c, 'cerrar')}
                            disabled={busy === `cerrar-${c.id}`}
                            className="px-2.5 py-1.5 text-xs rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-50"
                          >
                            Cerrar
                          </button>
                        )}
                        {c.access_paused_at && !c.access_restored_at ? (
                          <button
                            type="button"
                            onClick={() => accionAcceso(c, 'restaurar_acceso')}
                            disabled={busy === `restaurar_acceso-${c.id}`}
                            className="px-2.5 py-1.5 text-xs rounded-md border border-emerald-500/40 text-emerald-300 hover:bg-emerald-500/10 disabled:opacity-50"
                          >
                            Restaurar acceso
                          </button>
                        ) : !c.access_paused_at && ['enviado', 'en_recobro', 'devuelto'].includes(c.estado) ? (
                          <button
                            type="button"
                            onClick={() => accionAcceso(c, 'pausar_acceso')}
                            disabled={busy === `pausar_acceso-${c.id}`}
                            className="px-2.5 py-1.5 text-xs rounded-md border border-border text-muted-foreground hover:text-foreground disabled:opacity-50"
                          >
                            Pausar acceso
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </TablaLista>
          </div>
        )}
      </section>

      {/* Importar resultado */}
      <section className="bg-card/50 border border-border rounded-lg p-4 space-y-3">
        <div>
          <h2 className="text-sm font-semibold text-foreground flex items-center gap-2">
            <FileUp className="w-4 h-4 text-brand-400" /> Importar resultado de la agencia
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            CSV con columnas <code className="text-foreground">id_caso</code>,{' '}
            <code className="text-foreground">estado</code> y, si aplica,{' '}
            <code className="text-foreground">importe_recuperado</code>, <code className="text-foreground">fecha</code>{' '}
            y <code className="text-foreground">nota</code>. Estados válidos: en gestión, recuperado, cerrado o
            devuelto. Las filas con error no se aplican. Al marcar un caso como recuperado con importe se registra el
            cobro en la venta, la comisión de la agencia en Gastos (si tiene % configurado) y se restaura el acceso si
            estaba pausado.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={fileRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) leerArchivo(f)
            }}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="px-3 py-2 text-sm rounded-md border border-border text-foreground hover:bg-muted/30"
          >
            Elegir archivo CSV
          </button>
          <span className="text-xs text-muted-foreground">o pega el CSV abajo</span>
        </div>
        <label htmlFor="csv-resultado" className="sr-only">
          CSV de resultado
        </label>
        <textarea
          id="csv-resultado"
          value={csvTexto}
          onChange={(e) => {
            setCsvTexto(e.target.value)
            setPreview(null)
          }}
          rows={4}
          placeholder={'id_caso,estado,importe_recuperado,fecha,nota\n...'}
          className="w-full px-3 py-2 text-base sm:text-sm rounded-md bg-background border border-border text-foreground font-mono"
        />
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={vistaPrevia}
            disabled={busy === 'preview' || !csvTexto.trim()}
            className="px-3 py-2 text-sm rounded-md border border-border text-foreground hover:bg-muted/30 disabled:opacity-50"
          >
            Ver vista previa
          </button>
          {preview && !preview.aplicar && filasAplicables > 0 && (
            <button
              type="button"
              onClick={aplicarImportacion}
              disabled={busy === 'aplicar'}
              className="px-3 py-2 text-sm rounded-md bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              Aplicar {filasAplicables} cambio{filasAplicables === 1 ? '' : 's'}
            </button>
          )}
        </div>
        {preview && (
          <div className="space-y-2">
            <p className="text-xs text-muted-foreground">
              {preview.aplicar
                ? `Importación aplicada: ${preview.aplicados} actualizado${preview.aplicados === 1 ? '' : 's'}, ${preview.errores} con error.`
                : `Vista previa: ${filasAplicables} cambio${filasAplicables === 1 ? '' : 's'} listo${filasAplicables === 1 ? '' : 's'}, ${preview.errores} fila${preview.errores === 1 ? '' : 's'} con error.`}
            </p>
            <div className="overflow-x-auto border border-border rounded-md">
              <TablaLista className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-muted-foreground text-xs uppercase tracking-wide">
                    <th className="px-3 py-2 font-medium">Línea</th>
                    <th className="px-3 py-2 font-medium">Caso</th>
                    <th className="px-3 py-2 font-medium">Cambio</th>
                    <th className="px-3 py-2 font-medium">Resultado</th>
                  </tr>
                </thead>
                <tbody>
                  {preview.filas.map((f, i) => (
                    <tr key={`${f.linea}-${f.idCaso}-${i}`} className="border-b border-border/50 last:border-0">
                      <td className="px-3 py-2 text-muted-foreground">{f.linea || '—'}</td>
                      <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                        {f.idCaso ? `${f.idCaso.slice(0, 8)}…` : '—'}
                      </td>
                      <td className="px-3 py-2 text-foreground">
                        {f.estadoActual ? ETIQUETA_ESTADO[f.estadoActual] : '—'}
                        {f.estadoNuevo && f.estadoActual !== f.estadoNuevo
                          ? ` → ${ETIQUETA_ESTADO[f.estadoNuevo]}`
                          : ''}
                      </td>
                      <td className="px-3 py-2 text-xs">
                        {f.error ? (
                          <span className="text-red-400">{f.error}</span>
                        ) : f.sinCambio ? (
                          <span className="text-muted-foreground">Sin cambio</span>
                        ) : preview.aplicar ? (
                          <span className="text-emerald-400">Aplicado</span>
                        ) : (
                          <span className="text-brand-300">Listo para aplicar</span>
                        )}
                        {f.aviso && <span className="block text-amber-300 mt-0.5">{f.aviso}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </TablaLista>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}
