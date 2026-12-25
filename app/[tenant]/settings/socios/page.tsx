'use client'

import { Skeleton } from '@/components/ui/skeleton'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Estado, MenuFila, Persona, Tabla } from '@/components/cobros/tabla'
import { Aviso, BarraFila, PrimerPaso, Tarjeta } from '@/components/marketing/graficas'
import { tenantUsersQuery } from '@/lib/users'
import { formatPercent } from '@/lib/utils'
import { Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useSesion, useTenantId } from '@/lib/tenant-context'

type Partner = {
  id: string
  name: string
  profit_percent: number
  notes: string | null
  is_active: boolean
  user_id: string | null
}

type SimpleUser = { id: string; full_name: string }

const SIN_USUARIO = 'ninguno'

export default function SociosSettingsPage() {
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [partners, setPartners] = useState<Partner[]>([])
  const [loading, setLoading] = useState(true)
  const [tableMissing, setTableMissing] = useState(false)

  const [nName, setNName] = useState('')
  const [nPercent, setNPercent] = useState('')
  const [nNotes, setNNotes] = useState('')
  const [nUserId, setNUserId] = useState('')
  const [users, setUsers] = useState<SimpleUser[]>([])
  const [adding, setAdding] = useState(false)
  const [alta, setAlta] = useState(false)
  const [error, setError] = useState(false)
  // La RLS deja LEER socios a todo el equipo pero solo escribir a admin/director. Mostrar el
  // formulario y los botones a quien no puede escribir solo produce fallos silenciosos.
  const [canWrite, setCanWrite] = useState(false)

  // DOS VIAJES DE RED MENOS. Leer el propio rol era `auth.getUser()` + `from('users')` en serie, y el
  // layout acaba de hacer exactamente eso para decidir si dejar entrar aquí.
  useEffect(() => {
    setCanWrite(sesion?.rol === 'admin' || sesion?.rol === 'director')
  }, [sesion])

  const load = useCallback(async () => {
    const sb = createClient()
    const [partnersRes, usersRes] = await Promise.all([
      sb.from('partners').select('*').eq('tenant_id', tenantId).order('profit_percent', { ascending: false }),
      tenantUsersQuery(sb, tenantId, 'id, full_name').order('full_name'),
    ])
    // Solo "la tabla no existe" (42P01). El patrón anterior incluía la palabra "partners", así que
    // un "permission denied for table partners" se mostraba como "falta la migración".
    if (
      partnersRes.error &&
      (partnersRes.error.code === '42P01' || /relation .* does not exist/i.test(partnersRes.error.message))
    )
      setTableMissing(true)
    else setError(!!partnersRes.error)
    if (partnersRes.data) setPartners(partnersRes.data as Partner[])
    setUsers((usersRes.data as unknown as SimpleUser[]) ?? [])
    setLoading(false)
  }, [tenantId])

  useEffect(() => {
    load()
  }, [load])

  const totalPercent = partners.filter((p) => p.is_active).reduce((sum, p) => sum + Number(p.profit_percent), 0)

  const addPartner = async () => {
    const name = nName.trim()
    const percent = parseFloat(nPercent)
    if (!name) {
      toast.error('Ponle nombre al socio')
      return
    }
    if (!Number.isFinite(percent) || percent <= 0 || percent > 100) {
      toast.error('Indica un % de beneficio válido (0-100)')
      return
    }
    setAdding(true)
    const sb = createClient()
    const { data, error } = await sb
      .from('partners')
      .insert({
        name,
        profit_percent: percent,
        notes: nNotes.trim() || null,
        is_active: true,
        tenant_id: tenantId,
        user_id: nUserId || null,
      })
      .select()
      .single()
    setAdding(false)
    if (error) {
      toast.error('No se pudo añadir el socio', { description: error.message })
      return
    }
    setPartners((prev) =>
      [...prev, data as Partner].sort((a, b) => Number(b.profit_percent) - Number(a.profit_percent))
    )
    setNName('')
    setNPercent('')
    setNNotes('')
    setNUserId('')
    setAlta(false)
    toast.success('Socio añadido')
  }

  // La RLS deja LEER socios a todo el equipo pero solo escribir a admin/director, y un write
  // bloqueado por RLS no da error: afecta a 0 filas en silencio. Sin pedir las filas devueltas, la
  // UI decía "eliminado" y quitaba la fila de pantalla mientras en la base seguía intacta.
  const toggleActive = async (p: Partner) => {
    const sb = createClient()
    const { data, error } = await sb
      .from('partners')
      .update({ is_active: !p.is_active })
      .eq('id', p.id)
      .eq('tenant_id', tenantId)
      .select('id')
    if (error) {
      toast.error('No se pudo actualizar', { description: error.message })
      return
    }
    if (!data || data.length === 0) {
      toast.error('No tienes permisos para modificar socios')
      return
    }
    setPartners((prev) => prev.map((x) => (x.id === p.id ? { ...x, is_active: !x.is_active } : x)))
  }

  const deletePartner = async (id: string) => {
    if (!window.confirm('¿Eliminar este socio?')) return
    const sb = createClient()
    const { data, error } = await sb.from('partners').delete().eq('id', id).eq('tenant_id', tenantId).select('id')
    if (error) {
      toast.error('No se pudo eliminar', { description: error.message })
      return
    }
    if (!data || data.length === 0) {
      toast.error('No tienes permisos para eliminar socios')
      return
    }
    setPartners((prev) => prev.filter((p) => p.id !== id))
  }

  const activos = partners.filter((p) => p.is_active)
  const pct = (n: number) => formatPercent(n, Number.isInteger(n) ? 0 : 2)

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Socios</h1>
          <p className="mt-1 text-sm text-muted-foreground">Qué parte de los beneficios se lleva cada uno</p>
        </div>
        {canWrite && !tableMissing && (
          <Button onClick={() => setAlta(true)}>
            <Plus /> Añadir socio
          </Button>
        )}
      </div>

      {(error || tableMissing) && (
        <div role="alert">
          <Aviso
            titulo={tableMissing ? 'Falta preparar esta sección' : 'No se han podido cargar los socios'}
            accion={
              !tableMissing && (
                <Button variant="outline" onClick={() => void load()}>
                  Reintentar
                </Button>
              )
            }
          >
            {tableMissing ? 'Pide al equipo técnico que la active.' : 'Puede haber socios aunque no salgan aquí.'}
          </Aviso>
        </div>
      )}

      {loading ? (
        <Skeleton className="h-48" />
      ) : partners.length === 0 ? (
        !error &&
        !tableMissing && (
          <PrimerPaso titulo="Aún no hay socios">
            Añade a cada uno con su parte y verás en Finanzas cuánto le toca cada mes.
          </PrimerPaso>
        )
      ) : (
        <>
          <Tarjeta
            titulo="Reparto"
            nota={
              totalPercent > 100
                ? `Suma ${pct(totalPercent)}: pasa del 100 %`
                : totalPercent < 100
                  ? `Queda sin repartir un ${pct(100 - totalPercent)}`
                  : 'Todo repartido'
            }
          >
            <ul className="mt-4 space-y-3">
              {activos.map((p) => (
                <BarraFila key={p.id} etiqueta={p.name} pct={Number(p.profit_percent)}>
                  <span className="font-medium text-foreground">{pct(Number(p.profit_percent))}</span>
                </BarraFila>
              ))}
            </ul>
          </Tarjeta>
          <Tabla columnas={['Socio', 'Su parte', 'Ve sus ganancias', '']} minimo="min-w-[640px]">
            {partners.map((p) => (
              <tr key={p.id} className="border-b border-border/50 last:border-0">
                <td className="max-w-64 p-3">
                  <Persona href={null} nombre={p.name} detalle={p.notes} />
                </td>
                <td className="whitespace-nowrap p-3 tabular-nums">
                  {p.is_active ? pct(Number(p.profit_percent)) : <Estado tono="gris">Fuera del reparto</Estado>}
                </td>
                <td className="p-3 text-muted-foreground">
                  {p.user_id ? `Sí, como ${users.find((u) => u.id === p.user_id)?.full_name ?? 'usuario'}` : 'No'}
                </td>
                <td className="p-3">
                  <div className="flex justify-end">
                    <MenuFila
                      etiqueta={`Acciones de ${p.name}`}
                      acciones={[
                        canWrite && {
                          texto: p.is_active ? 'Sacar del reparto' : 'Volver a incluir',
                          onClick: () => void toggleActive(p),
                        },
                        canWrite && { texto: 'Eliminar', peligro: true, onClick: () => void deletePartner(p.id) },
                      ]}
                    />
                  </div>
                </td>
              </tr>
            ))}
          </Tabla>
        </>
      )}

      {!canWrite && !loading && (
        <p className="text-sm text-muted-foreground">Solo dirección puede cambiar el reparto.</p>
      )}

      <Dialog open={alta} onOpenChange={(o) => !adding && setAlta(o)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Añadir socio</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-[1fr_7rem]">
              <div className="space-y-2">
                <Label htmlFor="socio-nombre">Nombre</Label>
                <Input id="socio-nombre" value={nName} onChange={(e) => setNName(e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="socio-parte">Su parte (%)</Label>
                <Input
                  id="socio-parte"
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={nPercent}
                  onChange={(e) => setNPercent(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Usuario de la app (opcional)</Label>
              <Select value={nUserId || SIN_USUARIO} onValueChange={(v) => setNUserId(v === SIN_USUARIO ? '' : v)}>
                <SelectTrigger aria-label="Usuario de la app">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SIN_USUARIO}>Ninguno</SelectItem>
                  {users.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Si lo eliges, verá sus ganancias en Finanzas.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="socio-notas">Notas (opcional)</Label>
              <Input id="socio-notas" value={nNotes} onChange={(e) => setNNotes(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAlta(false)} disabled={adding}>
                Cancelar
              </Button>
              <Button onClick={() => void addPartner()} disabled={adding}>
                {adding && <Loader2 className="animate-spin" />} Añadir
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
