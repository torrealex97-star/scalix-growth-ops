'use client'

import { Skeleton } from '@/components/ui/skeleton'
import { tenantUsersQuery } from '@/lib/users'

import { useState, useEffect, useMemo, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Plus, Loader2 } from 'lucide-react'
import { formatDate, formatNumber } from '@/lib/utils'
import { toast } from 'sonner'
import { Estado, FilaFicha, MenuFila, Persona, Tabla, type Tono } from '@/components/cobros/tabla'
import { toDateInputValue } from '@/lib/filters/period'
import type { CommissionRule, ParticipantType } from '@/lib/types/database'
import { PORCENTAJE_SIN_REGLA } from '@/lib/commissions/calculator'
import { useSesion, useTenantId } from '@/lib/tenant-context'

const PARTICIPANT_LABELS: Record<ParticipantType, string> = {
  // 'collaborator' entra con la migración de Colaboradores (20260918150000).
  setter: 'Setter',
  closer: 'Closer',
  affiliate: 'Colaborador (clásico)',
  collaborator: 'Colaborador',
  // Solo para pintar filas del ledger: la cold caller cobra un importe fijo por tramos, que se
  // configura en Cold calling → Ajustes, no con una regla de porcentaje de esta pantalla.
  cold_caller: 'Cold Caller',
}

const PLURAL: Record<ParticipantType, string> = {
  setter: 'Todos los setters',
  closer: 'Todos los closers',
  affiliate: 'Todos los colaboradores (clásico)',
  collaborator: 'Todos los colaboradores',
  cold_caller: 'Todos los cold callers',
}

/** Una regla «activa» con la fecha pasada ya no se aplica: decir «Activa» engañaba. */
function estadoRegla(r: CommissionRule, hoy: string): { texto: string; tono: Tono } {
  if (!r.is_active) return { texto: 'Apagada', tono: 'gris' }
  if (r.active_to && r.active_to.slice(0, 10) < hoy) return { texto: 'Caducada', tono: 'gris' }
  if (r.active_from && r.active_from.slice(0, 10) > hoy) return { texto: 'Aún no empieza', tono: 'ambar' }
  return { texto: 'Se aplica', tono: 'marca' }
}

type SimpleUser = {
  id: string
  full_name: string
  roles: { key: string } | { key: string }[] | null
}

type SimpleTramo = {
  id: string
  name: string
  emoji: string | null
}

const formatMoney = (n: number) => formatNumber(n, { minimumFractionDigits: 0, maximumFractionDigits: 0 })

export default function CommissionRulesPage() {
  const tenantId = useTenantId()
  // Sesión ya resuelta por el layout: evita repetir auth.getUser() + from('users') aquí.
  const sesion = useSesion()
  const [rules, setRules] = useState<CommissionRule[]>([])
  const [users, setUsers] = useState<SimpleUser[]>([])
  const [tramos, setTramos] = useState<SimpleTramo[]>([])
  const [loading, setLoading] = useState(true)
  const [fallo, setFallo] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [currentUserRole, setCurrentUserRole] = useState<string>('')

  // Edición / borrado
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [ruleToDelete, setRuleToDelete] = useState<CommissionRule | null>(null)
  const [deleting, setDeleting] = useState(false)

  // Form
  const [participantType, setParticipantType] = useState<ParticipantType>('closer')
  const [userId, setUserId] = useState<string>('all')
  const [minCash, setMinCash] = useState('0')
  const [maxCash, setMaxCash] = useState('')
  const [percent, setPercent] = useState('')
  const [label, setLabel] = useState('')
  const [tramoId, setTramoId] = useState<string>('none')
  const [activeFrom, setActiveFrom] = useState(toDateInputValue())
  const [activeTo, setActiveTo] = useState('')

  const isEditing = editingRuleId !== null
  const canManageRules = ['admin', 'director'].includes(currentUserRole)

  const fetchRules = async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('commission_rules')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('participant_type')
      .order('min_cash', { ascending: true })

    setFallo(error?.message ?? null)
    if (!error) {
      setRules(data ?? [])
    }
    setLoading(false)
  }

  const fetchUsers = async () => {
    const supabase = createClient()
    const { data, error } = await tenantUsersQuery(supabase, tenantId, 'id, full_name, roles(key)')
      .eq('is_active', true)
      .order('full_name')

    if (!error) {
      setUsers((data as unknown as SimpleUser[]) ?? [])
    }
  }

  const fetchTramos = async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('sales_tramos')
      .select('id, name, emoji')
      .eq('is_active', true)
      .eq('tenant_id', tenantId)
      .order('sort_order', { ascending: true })

    if (!error) {
      setTramos((data as unknown as SimpleTramo[]) ?? [])
    }
  }

  useEffect(() => {
    fetchRules()
    fetchUsers()
    fetchTramos()
    // El rol propio ya viene en la sesión: antes eran dos consultas en serie (`auth.getUser()` +
    // `from('users')`) para releer lo que el layout acababa de traer.
    setCurrentUserRole(sesion?.rol ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesion])

  const getRoleKey = (u: SimpleUser): string | null => {
    if (!u.roles) return null
    if (Array.isArray(u.roles)) return u.roles[0]?.key ?? null
    return u.roles.key ?? null
  }

  const usersForType = useMemo(() => users.filter((u) => getRoleKey(u) === participantType), [users, participantType])

  const userNameById = useMemo(() => {
    const map = new Map<string, string>()
    users.forEach((u) => map.set(u.id, u.full_name))
    return map
  }, [users])

  const tramoNameById = useMemo(() => {
    const map = new Map<string, string>()
    tramos.forEach((t) => map.set(t.id, `${t.emoji ? `${t.emoji} ` : ''}${t.name}`))
    return map
  }, [tramos])

  // Al cambiar el tipo manualmente (no al precargar la edición), resetea el rep seleccionado si ya no aplica
  const skipUserResetRef = useRef(false)
  useEffect(() => {
    if (skipUserResetRef.current) {
      skipUserResetRef.current = false
      return
    }
    setUserId('all')
  }, [participantType])

  const resetForm = () => {
    setEditingRuleId(null)
    setParticipantType('closer')
    setUserId('all')
    setMinCash('0')
    setMaxCash('')
    setPercent('')
    setLabel('')
    setTramoId('none')
    setActiveFrom(toDateInputValue())
    setActiveTo('')
  }

  const openCreateDialog = () => {
    resetForm()
    setDialogOpen(true)
  }

  const openEditDialog = (rule: CommissionRule) => {
    skipUserResetRef.current = true
    setEditingRuleId(rule.id)
    setParticipantType(rule.participant_type)
    setUserId(rule.user_id ?? 'all')
    setMinCash(String(rule.min_cash ?? 0))
    setMaxCash(rule.max_cash !== null ? String(rule.max_cash) : '')
    setPercent(String(rule.percent ?? ''))
    setLabel(rule.label ?? '')
    setTramoId(rule.tramo_id ?? 'none')
    setActiveFrom(rule.active_from ? rule.active_from.split('T')[0] : toDateInputValue())
    setActiveTo(rule.active_to ? rule.active_to.split('T')[0] : '')
    setDialogOpen(true)
  }

  const handleSubmit = async () => {
    if (!percent || !activeFrom) {
      toast.error('Completa todos los campos obligatorios')
      return
    }

    const min = minCash ? parseFloat(minCash) : 0
    const max = maxCash ? parseFloat(maxCash) : null

    if (max !== null && max <= min) {
      toast.error('El "Hasta" del tramo debe ser mayor que el "Desde"')
      return
    }

    setSubmitting(true)
    const supabase = createClient()

    const payload = {
      participant_type: participantType,
      user_id: userId === 'all' ? null : userId,
      percent: parseFloat(percent),
      min_cash: min,
      max_cash: max,
      label: label || null,
      tramo_id: tramoId === 'none' ? null : tramoId,
      active_from: activeFrom,
      active_to: activeTo || null,
    }

    const { error } = isEditing
      ? await supabase.from('commission_rules').update(payload).eq('id', editingRuleId).eq('tenant_id', tenantId)
      : await supabase.from('commission_rules').insert({ ...payload, is_active: true, tenant_id: tenantId })

    setSubmitting(false)
    if (error) {
      toast.error(isEditing ? 'Error al actualizar la regla' : 'Error al crear la regla', {
        description: error.message,
      })
      return
    }

    toast.success(isEditing ? 'Regla actualizada' : 'Regla creada')
    setDialogOpen(false)
    resetForm()
    fetchRules()
  }

  const handleDeleteRule = async () => {
    if (!ruleToDelete) return
    setDeleting(true)
    const supabase = createClient()
    const { error } = await supabase
      .from('commission_rules')
      .delete()
      .eq('id', ruleToDelete.id)
      .eq('tenant_id', tenantId)

    setDeleting(false)
    if (error) {
      toast.error('Error al eliminar la regla', { description: error.message })
      return
    }

    toast.success('Regla eliminada')
    setRuleToDelete(null)
    fetchRules()
  }

  const toggleActive = async (rule: CommissionRule) => {
    const supabase = createClient()
    const { error } = await supabase
      .from('commission_rules')
      .update({ is_active: !rule.is_active })
      .eq('id', rule.id)
      .eq('tenant_id', tenantId)

    if (error) {
      toast.error('Error al actualizar la regla')
      return
    }
    fetchRules()
  }

  const sortedRules = useMemo(() => {
    return [...rules].sort((a, b) => {
      if (a.participant_type !== b.participant_type) {
        return a.participant_type.localeCompare(b.participant_type)
      }
      // Primero la general y después las de cada persona, cada una con sus tramos seguidos.
      const deQuien = (r: CommissionRule) => (r.user_id ? (userNameById.get(r.user_id) ?? '~') : '')
      return deQuien(a).localeCompare(deQuien(b)) || a.min_cash - b.min_cash
    })
  }, [rules, userNameById])

  const hoy = toDateInputValue()
  // Sin regla general, el cálculo usa un porcentaje fijo: tiene que verse aquí, no descubrirse en la nómina.
  const sinRegla = (['closer', 'setter'] as const).filter(
    (rol) =>
      !rules.some(
        (r) => r.participant_type === rol && !r.user_id && !r.tramo_id && estadoRegla(r, hoy).texto === 'Se aplica'
      )
  )
  const abrirPara = (rol: ParticipantType) => {
    resetForm()
    setParticipantType(rol)
    setDialogOpen(true)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Reglas de comisión</h1>
          <p className="text-muted-foreground text-sm mt-1">Qué porcentaje cobra cada uno y desde cuándo</p>
        </div>
        {canManageRules && (
          <Button onClick={openCreateDialog}>
            <Plus /> Nueva regla
          </Button>
        )}
      </div>

      {loading ? (
        <Skeleton className="h-48" />
      ) : fallo ? (
        <div className="rounded-lg border border-border p-8 text-center text-sm" role="alert">
          <p>No se han podido cargar las reglas.</p>
          <p className="mt-1 text-xs text-muted-foreground">{fallo}</p>
          <button type="button" onClick={() => void fetchRules()} className="mt-3 text-brand-400 hover:underline">
            Reintentar
          </button>
        </div>
      ) : (
        <Tabla columnas={['Para quién', 'Cobra', 'Cuándo', 'Vigencia', 'Estado', '']} minimo="min-w-[760px]">
          {sinRegla.map((rol) => (
            <tr key={rol} className="border-b border-border/50 last:border-0">
              <td className="p-3">
                <Persona href={null} nombre={PLURAL[rol]} detalle="Si no tienen una regla propia" />
              </td>
              <td className="p-3 font-medium tabular-nums">{formatNumber(PORCENTAJE_SIN_REGLA[rol])} %</td>
              <td className="p-3 text-muted-foreground">Siempre</td>
              <td className="p-3 text-muted-foreground">Hasta que crees una regla</td>
              <td className="p-3">
                <Estado tono="gris">Por defecto</Estado>
              </td>
              <td className="p-3">
                <div className="flex justify-end">
                  <MenuFila
                    etiqueta={`Acciones de ${PLURAL[rol]}`}
                    acciones={[canManageRules && { texto: 'Crear su regla', onClick: () => abrirPara(rol) }]}
                  />
                </div>
              </td>
            </tr>
          ))}
          {sortedRules.map((rule) => {
            const estado = estadoRegla(rule, hoy)
            const abrir = canManageRules ? () => openEditDialog(rule) : undefined
            const quien = rule.user_id
              ? (userNameById.get(rule.user_id) ?? 'Alguien que ya no está')
              : PLURAL[rule.participant_type]
            const cobrado =
              rule.max_cash !== null
                ? `Con ${formatMoney(rule.min_cash)} – ${formatMoney(rule.max_cash)} € cobrados`
                : rule.min_cash > 0
                  ? `A partir de ${formatMoney(rule.min_cash)} € cobrados`
                  : 'Siempre'
            return (
              <FilaFicha key={rule.id} href={null} onAbrir={abrir}>
                <td className="max-w-72 p-3">
                  <Persona
                    href={null}
                    onAbrir={abrir}
                    nombre={quien}
                    detalle={[rule.user_id && PARTICIPANT_LABELS[rule.participant_type], rule.label]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                </td>
                <td className="p-3 font-medium tabular-nums">{formatNumber(Number(rule.percent))} %</td>
                <td className="p-3 text-muted-foreground">
                  {rule.tramo_id ? `En el nivel ${tramoNameById.get(rule.tramo_id) ?? 'eliminado'}` : cobrado}
                </td>
                <td className="p-3 whitespace-nowrap text-muted-foreground">
                  Desde {formatDate(rule.active_from)}
                  {rule.active_to && ` hasta ${formatDate(rule.active_to)}`}
                </td>
                <td className="p-3">
                  <Estado tono={estado.tono}>{estado.texto}</Estado>
                </td>
                <td className="p-3">
                  <div className="flex justify-end">
                    <MenuFila
                      etiqueta={`Acciones de la regla: ${quien}`}
                      acciones={
                        canManageRules
                          ? [
                              { texto: 'Editar', onClick: () => openEditDialog(rule) },
                              { texto: rule.is_active ? 'Apagar' : 'Encender', onClick: () => void toggleActive(rule) },
                              { texto: 'Eliminar', onClick: () => setRuleToDelete(rule), peligro: true },
                            ]
                          : []
                      }
                    />
                  </div>
                </td>
              </FilaFicha>
            )
          })}
        </Tabla>
      )}

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open)
          if (!open) resetForm()
        }}
      >
        <DialogContent className="bg-card border-border text-foreground max-w-md max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Editar regla' : 'Nueva regla'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 mt-2">
            <div className="space-y-2">
              <Label>Rol *</Label>
              <Select value={participantType} onValueChange={(v) => setParticipantType(v as ParticipantType)}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="setter">Setter</SelectItem>
                  <SelectItem value="closer">Closer</SelectItem>
                  <SelectItem value="affiliate">Colaborador (clásico)</SelectItem>
                  <SelectItem value="collaborator">Colaborador</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {(participantType === 'affiliate' || participantType === 'collaborator') && (
              <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
                A los colaboradores se les paga el porcentaje de su ficha. Esta regla solo sirve para rellenar su
                contrato.
              </p>
            )}

            <div className="space-y-2">
              <Label>Para quién</Label>
              <Select value={userId} onValueChange={setUserId}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="all">Todos</SelectItem>
                  {usersForType.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.full_name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                &quot;Todos&quot; aplica a cualquier {PARTICIPANT_LABELS[participantType].toLowerCase()} sin regla
                propia.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Según lo que lleva cobrado</Label>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  type="number"
                  min="0"
                  step="1"
                  aria-label="Desde (€)"
                  value={minCash}
                  onChange={(e) => setMinCash(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="Desde (€)"
                />
                <Input
                  type="number"
                  min="0"
                  step="1"
                  aria-label="Hasta (€)"
                  value={maxCash}
                  onChange={(e) => setMaxCash(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="Hasta (€), o vacío"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Cuenta todo lo cobrado de sus ventas desde el principio, menos lo devuelto. Al pasar de tramo cambian
                también sus comisiones que aún no se han pagado.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Según su nivel</Label>
              <Select value={tramoId} onValueChange={setTramoId}>
                <SelectTrigger className="bg-muted border-border">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-card border-border">
                  <SelectItem value="none">No depende del nivel</SelectItem>
                  {tramos.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.emoji ? `${t.emoji} ` : ''}
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Si está en este nivel, este porcentaje manda sobre el que depende de lo cobrado.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Porcentaje (%) *</Label>
              <Input
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={percent}
                onChange={(e) => setPercent(e.target.value)}
                className="bg-muted border-border"
                placeholder="10.00"
              />
            </div>

            <div className="space-y-2">
              <Label>Etiqueta</Label>
              <Input
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="bg-muted border-border"
                placeholder="Ej: Tramo 0-10k"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label>Activa desde *</Label>
                <Input
                  type="date"
                  value={activeFrom}
                  onChange={(e) => setActiveFrom(e.target.value)}
                  className="bg-muted border-border"
                />
              </div>
              <div className="space-y-2">
                <Label>Activa hasta</Label>
                <Input
                  type="date"
                  value={activeTo}
                  onChange={(e) => setActiveTo(e.target.value)}
                  className="bg-muted border-border"
                  placeholder="Sin fecha de fin"
                />
              </div>
            </div>
            <p className="text-xs text-muted-foreground -mt-2">
              Sin fecha de fin, la regla se aplica hasta que la apagues.
            </p>

            <div className="flex justify-end gap-3 pt-2">
              <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={submitting}>
                Cancelar
              </Button>
              <Button onClick={handleSubmit} disabled={submitting || !percent || !activeFrom}>
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                    {isEditing ? 'Guardando...' : 'Creando...'}
                  </>
                ) : isEditing ? (
                  'Guardar'
                ) : (
                  'Crear regla'
                )}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={ruleToDelete !== null} onOpenChange={(open) => !open && setRuleToDelete(null)}>
        <AlertDialogContent className="bg-card border-border text-foreground">
          <AlertDialogHeader>
            <AlertDialogTitle>Eliminar regla de comisión</AlertDialogTitle>
            <AlertDialogDescription className="text-muted-foreground">
              Esta acción no se puede deshacer. Se eliminará la regla
              {ruleToDelete?.label ? ` "${ruleToDelete.label}"` : ''} para{' '}
              {ruleToDelete ? PARTICIPANT_LABELS[ruleToDelete.participant_type] : ''}.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDeleteRule}
              disabled={deleting}
              className="bg-red-600 hover:bg-red-700 focus:ring-red-600"
            >
              {deleting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                  Eliminando...
                </>
              ) : (
                'Eliminar'
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
