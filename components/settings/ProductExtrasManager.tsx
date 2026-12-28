'use client'

import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Plus, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { MenuFila } from '@/components/cobros/tabla'
import { useTenantId } from '@/lib/tenant-context'

type ProductExtra = {
  id: string
  name: string
  description: string | null
  is_active: boolean
}

export function ProductExtrasManager() {
  const tenantId = useTenantId()
  const [extras, setExtras] = useState<ProductExtra[]>([])
  const [available, setAvailable] = useState<boolean | null>(null)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)

  const fetchExtras = useCallback(async () => {
    const supabase = createClient()
    const { data, error } = await supabase
      .from('product_extras')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('sort_order', { ascending: true })
      .order('name', { ascending: true })
    if (error) {
      setAvailable(false)
      return
    }
    setAvailable(true)
    setExtras((data as ProductExtra[]) ?? [])
  }, [tenantId])

  useEffect(() => {
    fetchExtras()
  }, [fetchExtras])

  const addExtra = async () => {
    if (!name.trim()) {
      toast.error('Pon un nombre al extra')
      return
    }
    setSaving(true)
    const supabase = createClient()
    const { error } = await supabase.from('product_extras').insert({
      name: name.trim(),
      description: description.trim() || null,
      is_active: true,
      tenant_id: tenantId,
    })
    setSaving(false)
    if (error) {
      toast.error('No se pudo crear', { description: error.message })
      return
    }
    setName('')
    setDescription('')
    toast.success('Extra creado')
    fetchExtras()
  }

  const toggleActive = async (e: ProductExtra) => {
    const supabase = createClient()
    const { error } = await supabase
      .from('product_extras')
      .update({ is_active: !e.is_active })
      .eq('id', e.id)
      .eq('tenant_id', tenantId)
    if (error) toast.error('No se pudo cambiar el estado', { description: error.message })
    fetchExtras()
  }

  const removeExtra = async (e: ProductExtra) => {
    if (!window.confirm(`¿Borrar «${e.name}»? Si ya se ha vendido, es mejor apagarlo.`)) return
    const supabase = createClient()
    const { error } = await supabase.from('product_extras').delete().eq('id', e.id).eq('tenant_id', tenantId)
    if (error) {
      toast.error('No se pudo borrar', { description: error.message })
      return
    }
    fetchExtras()
  }

  if (available === false) return null

  return (
    <div className="space-y-4">
      <p className="text-xs text-muted-foreground">
        Una llamada individual, un mes más de formación… Salen al registrar la venta y al exportar los clientes.
      </p>

      <div className="flex flex-col sm:flex-row gap-2">
        <Input
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label="Nombre del extra"
          placeholder="Nombre (ej. Llamada 1-1)"
          className="bg-muted border-border"
        />
        <Input
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          aria-label="Descripción del extra"
          placeholder="Descripción (opcional)"
          className="bg-muted border-border"
        />
        <Button onClick={addExtra} disabled={saving} className="shrink-0">
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <>
              <Plus className="w-4 h-4 mr-1" />
              Añadir
            </>
          )}
        </Button>
      </div>

      {extras.length === 0 ? (
        <p className="text-sm text-muted-foreground">Aún no hay extras.</p>
      ) : (
        <ul className="divide-y divide-border">
          {extras.map((e) => (
            <li key={e.id} className="flex items-center justify-between py-2">
              <div>
                <span className={e.is_active ? 'text-foreground' : 'text-muted-foreground line-through'}>{e.name}</span>
                {e.description && <span className="text-xs text-muted-foreground ml-2">{e.description}</span>}
              </div>
              <MenuFila
                etiqueta={`Acciones de ${e.name}`}
                acciones={[
                  { texto: e.is_active ? 'Apagar' : 'Encender', onClick: () => void toggleActive(e) },
                  { texto: 'Borrar', onClick: () => void removeExtra(e), peligro: true },
                ]}
              />
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
