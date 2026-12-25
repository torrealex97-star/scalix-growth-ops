'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Check, Copy, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { crearPieza } from '@/lib/content/crear-pieza'
import { useSesion, useTenant, useTenantId } from '@/lib/tenant-context'

const boton =
  'inline-flex min-h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

/** Del gancho o título elegido a la pieza de Contenido. Al crearla, el botón pasa a abrirla. */
export function CrearPiezaBoton(p: { titulo: string; tipo: string; guion?: string; notas?: string }) {
  const tenant = useTenant()
  const tenantId = useTenantId()
  const sesion = useSesion()
  const [estado, setEstado] = useState<'libre' | 'creando' | { id: string }>('libre')

  const crear = async () => {
    setEstado('creando')
    try {
      setEstado({ id: await crearPieza({ ...p, tenantId, sesion }) })
      toast.success('Guardada en Contenido')
    } catch (e) {
      setEstado('libre')
      toast.error('No se pudo crear la pieza', { description: e instanceof Error ? e.message : '' })
    }
  }
  const copiar = async () => {
    try {
      await navigator.clipboard.writeText(p.titulo)
      toast.success('Copiado')
    } catch {
      toast.error('El navegador no dejó copiar')
    }
  }
  return (
    <div className="flex items-center gap-1">
      {typeof estado === 'object' ? (
        <Link
          href={`/${tenant}/marketing/contenido?pieza=${estado.id}`}
          className={`${boton} text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300`}
        >
          <Check className="h-3.5 w-3.5" /> Abrir y escribir el guion
        </Link>
      ) : (
        <button
          type="button"
          onClick={() => void crear()}
          disabled={estado === 'creando'}
          className={`${boton} border border-border text-foreground hover:bg-muted disabled:opacity-50`}
        >
          <Plus className="h-3.5 w-3.5" /> {estado === 'creando' ? 'Creando…' : 'Crear pieza'}
        </button>
      )}
      <button
        type="button"
        onClick={() => void copiar()}
        aria-label={`Copiar: ${p.titulo}`}
        className={`${boton} px-2 text-muted-foreground hover:bg-muted hover:text-foreground`}
      >
        <Copy className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
