'use client'

/**
 * Conectar otra app: cada subcuenta da a otra aplicación una clave de solo lectura para saber qué clientes tienen
 * derecho de acceso. La clave se ve una única vez, al crearla (lib/conexiones-app).
 */
import { useCallback, useEffect, useState } from 'react'
import { Check, ClipboardCopy, Loader2, Plug, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { EstadoPanel } from '@/components/ui/carga/EstadoPanel'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { MultiSelect } from '@/components/ui/multi-select'
import { esFalloVisible, pedir, type Fallo } from '@/lib/ui/pedir'

type Conexion = {
  id: string
  nombre: string
  clave_final: string
  producto_ids: string[] | null
  creada_at: string
  ultimo_uso_at: string | null
}
type Datos = { conexiones: Conexion[]; productos: { id: string; name: string }[]; api: string; mcp: string }
type Prueba = { total: number; sin_email: number; recuento: Record<string, number> }

const ESTADOS: [string, string][] = [
  ['al_dia', 'Al día'],
  ['impago', 'Con impago'],
  ['reserva', 'Solo reserva'],
  ['devolucion', 'Devolución'],
  ['contracargo', 'Contracargo'],
  ['cancelacion', 'Cancelación'],
]

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

function Copiable({ etiqueta, texto }: { etiqueta: string; texto: string }) {
  const [copiado, setCopiado] = useState(false)
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto)
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      toast.error('No se pudo copiar. Selecciona el texto y cópialo a mano.')
    }
  }
  return (
    <div>
      <p className="mb-1.5 text-sm text-muted-foreground">{etiqueta}</p>
      <div className="flex gap-2">
        <code className="min-w-0 flex-1 break-all rounded-lg border border-border bg-background px-3 py-2.5 text-sm">
          {texto}
        </code>
        <Button
          variant="outline"
          className="h-10 shrink-0"
          onClick={() => void copiar()}
          aria-label={`Copiar: ${etiqueta}`}
        >
          {copiado ? <Check className="h-4 w-4" /> : <ClipboardCopy className="h-4 w-4" />}
          <span className="max-sm:sr-only">{copiado ? 'Copiado' : 'Copiar'}</span>
        </Button>
      </div>
    </div>
  )
}

export function ConectarAppPanel({ tenant }: { tenant: string }) {
  const url = `/api/${tenant}/evergreen/conexiones-app`
  const [datos, setDatos] = useState<Datos | null>(null)
  const [falloCarga, setFalloCarga] = useState<Fallo | null>(null)
  const [creando, setCreando] = useState(false)
  const [nombre, setNombre] = useState('')
  const [productos, setProductos] = useState<string[]>([])
  const [clave, setClave] = useState<string | null>(null)
  const [quitar, setQuitar] = useState<Conexion | null>(null)
  const [prueba, setPrueba] = useState<Prueba | null>(null)
  const [ocupado, setOcupado] = useState<'crear' | 'revocar' | 'probar' | null>(null)

  const cargar = useCallback(
    async (signal?: AbortSignal) => {
      const r = await pedir<Datos>(url, { signal })
      if (r.ok) {
        setDatos(r.data)
        setFalloCarga(null)
      } else if (esFalloVisible(r)) setFalloCarga(r)
    },
    [url]
  )

  useEffect(() => {
    const control = new AbortController()
    void cargar(control.signal)
    return () => control.abort()
  }, [cargar])

  async function enviar<T>(accion: 'crear' | 'revocar' | 'probar', extra: Record<string, unknown> = {}) {
    setOcupado(accion)
    const r = await pedir<T>(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: accion, ...extra }),
      timeoutMs: 60_000,
    })
    setOcupado(null)
    if (r.ok) return r.data
    toast.error(r.mensaje)
    return null
  }

  async function crear() {
    const r = await enviar<{ clave: string }>('crear', { nombre, producto_ids: productos })
    if (!r) return
    setClave(r.clave)
    void cargar()
  }

  function cerrarAlta() {
    setCreando(false)
    setClave(null)
    setNombre('')
    setProductos([])
  }

  async function revocar(c: Conexion) {
    if (!(await enviar('revocar', { id: c.id }))) return
    setQuitar(null)
    toast.success(`«${c.nombre}» ya no puede leer tus datos`)
    void cargar()
  }

  if (falloCarga && !datos) {
    return (
      <EstadoPanel
        estado={falloCarga.tipo === 'permiso' ? 'sin_permiso' : 'error'}
        que="las apps conectadas"
        mensajeError={falloCarga.mensaje}
        onReintentar={falloCarga.reintentable ? () => void cargar() : undefined}
      />
    )
  }
  if (!datos) return <EstadoPanel estado="cargando" que="las apps conectadas" filasSkeleton={2} />

  const nombreProducto = new Map(datos.productos.map((p) => [p.id, p.name]))

  return (
    <div className="mx-auto max-w-3xl space-y-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h1 className="text-2xl font-bold text-foreground">Conectar otra app</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            ¿Quién tiene derecho a entrar? Tu otra app lo pregunta aquí y da, pausa o quita el acceso a cada cliente.
          </p>
        </div>
        <Button className="h-10" onClick={() => setCreando(true)}>
          <Plus className="h-4 w-4" /> Conectar app
        </Button>
      </header>

      <section aria-labelledby="apps-conectadas" className="dashboard-card">
        <h2 id="apps-conectadas" className="border-b border-border px-5 py-4 font-semibold">
          Apps conectadas
        </h2>
        {datos.conexiones.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <Plug className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden />
            <p className="mt-3 text-sm">Ninguna app lee tus clientes todavía.</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Pulsa «Conectar app», ponle nombre y pega la clave en la otra aplicación.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {datos.conexiones.map((c) => (
              <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <div className="min-w-0">
                  <p className="font-medium">{c.nombre}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {c.ultimo_uso_at ? `Última lectura: ${fecha(c.ultimo_uso_at)}` : 'Aún no ha leído nada'} · clave
                    acabada en {c.clave_final}
                  </p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    {c.producto_ids
                      ? c.producto_ids.map((id) => nombreProducto.get(id) ?? 'Producto borrado').join(', ')
                      : 'Todos los productos'}
                  </p>
                </div>
                <Button variant="outline" className="h-10" onClick={() => setQuitar(c)}>
                  Desconectar
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="que-recibe">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="que-recibe" className="font-semibold">
            Qué recibirá la otra app
          </h2>
          <Button
            variant="outline"
            className="h-10"
            disabled={ocupado === 'probar'}
            onClick={async () => setPrueba((await enviar<Prueba>('probar')) ?? prueba)}
          >
            {ocupado === 'probar' && <Loader2 className="h-4 w-4 animate-spin" />}
            Ver con mis datos
          </Button>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          El email de cada cliente, su estado y los días que lleva sin pagar. Nunca importes, nombres ni teléfonos, y no
          puede cambiar nada aquí.
        </p>
        {prueba && (
          <div className="mt-4" role="status">
            <dl className="divide-y divide-border border-y border-border">
              {ESTADOS.map(([id, texto]) => (
                <div key={id} className="flex justify-between py-2.5 text-sm">
                  <dt className="text-muted-foreground">{texto}</dt>
                  <dd className="tabular-nums">{prueba.recuento[id] ?? 0}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-sm text-muted-foreground">
              {prueba.total} {prueba.total === 1 ? 'cliente' : 'clientes'} en total, de todos los productos.
              {prueba.sin_email > 0 &&
                ` ${prueba.sin_email} ${prueba.sin_email === 1 ? 'venta no tiene' : 'ventas no tienen'} email y no se ${prueba.sin_email === 1 ? 'envía' : 'envían'}: complétalo en la ficha del contacto.`}
            </p>
          </div>
        )}
      </section>

      <section aria-labelledby="como-conectar" className="space-y-4">
        <h2 id="como-conectar" className="font-semibold">
          Cómo se conecta
        </h2>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-muted-foreground">
          <li>Pulsa «Conectar app» y copia la clave. Solo se enseña una vez.</li>
          <li>
            En la otra aplicación, abre sus ajustes de integraciones y pega la dirección de abajo y la clave. Si pide
            una cabecera, es <code className="text-foreground">Authorization: Bearer</code> seguida de la clave.
          </li>
          <li>Haz una lectura desde la otra app y vuelve: aquí debe aparecer la hora de la última lectura.</li>
        </ol>
        <Copiable etiqueta="Dirección si la otra app usa API" texto={datos.api} />
        <Copiable etiqueta="Dirección si la otra app usa MCP" texto={datos.mcp} />
      </section>

      <Dialog open={creando} onOpenChange={(abierto) => !abierto && ocupado !== 'crear' && cerrarAlta()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{clave ? 'Copia la clave ahora' : 'Conectar app'}</DialogTitle>
            <DialogDescription>
              {clave
                ? 'No se volverá a mostrar. Si la pierdes, desconecta la app y crea otra.'
                : 'Cada app lleva su propia clave, para poder quitar una sin tocar las demás.'}
            </DialogDescription>
          </DialogHeader>
          {clave ? (
            <Copiable etiqueta="Clave" texto={clave} />
          ) : (
            <form
              id="alta-conexion"
              className="space-y-4"
              onSubmit={(e) => {
                e.preventDefault()
                void crear()
              }}
            >
              <div className="space-y-1.5">
                <Label htmlFor="nombre-app">Nombre de la app</Label>
                <Input
                  id="nombre-app"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  maxLength={80}
                  placeholder="Portal de clientes"
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label>Clientes de qué productos</Label>
                <MultiSelect
                  options={datos.productos.map((p) => ({ value: p.id, label: p.name }))}
                  value={productos}
                  onChange={setProductos}
                  allLabel="Todos los productos"
                />
              </div>
            </form>
          )}
          <DialogFooter>
            {clave ? (
              <Button onClick={cerrarAlta}>Ya la he copiado</Button>
            ) : (
              <Button type="submit" form="alta-conexion" disabled={!nombre.trim() || ocupado === 'crear'}>
                {ocupado === 'crear' && <Loader2 className="h-4 w-4 animate-spin" />}
                Crear clave
              </Button>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!quitar} onOpenChange={(abierto) => !abierto && setQuitar(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Desconectar «{quitar?.nombre}»?</DialogTitle>
            <DialogDescription>
              Su clave deja de valer al momento. Para volver a conectarla habrá que crear otra.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setQuitar(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={ocupado === 'revocar'}
              onClick={() => quitar && void revocar(quitar)}
            >
              Desconectar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
