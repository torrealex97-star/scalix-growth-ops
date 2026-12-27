'use client'

import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Estado, FilaVacia, MenuFila, Tabla, type Tono } from '@/components/cobros/tabla'
import { Plegado } from '@/components/marketing/graficas'
import { Button } from '@/components/ui/button'
import type { ReferidoAdmin } from '@/lib/students/resenas-servidor'
import {
  ETIQUETAS_MOMENTO_RECOMPENSA,
  MOMENTOS_RECOMPENSA,
  fechaCorta,
  type ConfigReferidos,
  type MomentoRecompensa,
} from '@/lib/students/resenas'
import { cuantos, type AccionesResenas } from './tipos'

const ESTADO: Record<ReferidoAdmin['status'], { texto: string; tono: Tono }> = {
  registrado: { texto: 'Se apuntó', tono: 'gris' },
  activo: { texto: 'Compró', tono: 'marca' },
  pagado: { texto: 'Recompensa entregada', tono: 'gris' },
}

export function PersonasTraidas({ referidos, acciones }: { referidos: ReferidoAdmin[]; acciones: AccionesResenas }) {
  const compraron = referidos.filter((r) => r.sale_id).length
  const porEntregar = referidos.filter((r) => r.sale_id && r.status !== 'pagado').length
  return (
    <Plegado
      titulo="Personas que han traído tus clientes"
      resumen={
        referidos.length === 0
          ? 'Nadie todavía'
          : [
              referidos.length,
              compraron > 0 && `${compraron === 1 ? 'compró 1' : `compraron ${compraron}`}`,
              porEntregar > 0 && cuantos(porEntregar, 'recompensa por entregar', 'recompensas por entregar'),
            ]
              .filter(Boolean)
              .join(' · ')
      }
    >
      <div className="p-4">
        <Tabla columnas={['Quién', 'La trajo', 'Llegó', 'Cómo va', '']} minimo="min-w-[640px]">
          {referidos.length === 0 && (
            <FilaVacia columnas={5}>
              Sin datos: aún no hay referidos registrados. Aparecen aquí cuando alguien entra con el enlace de un
              cliente.
            </FilaVacia>
          )}
          {referidos.map((r) => (
            <tr key={r.id} className="border-b border-border/50 last:border-0">
              <td className="p-3 font-medium text-foreground">{r.referido}</td>
              <td className="p-3">{r.referidor}</td>
              <td className="p-3 tabular-nums text-muted-foreground">{fechaCorta(r.created_at)}</td>
              <td className="p-3">
                <Estado tono={ESTADO[r.status].tono}>
                  {ESTADO[r.status].texto}
                  {r.status === 'pagado' && r.reward_paid_at ? ` · ${fechaCorta(r.reward_paid_at)}` : ''}
                </Estado>
              </td>
              <td className="p-3 text-right">
                <MenuFila
                  etiqueta={`Más de ${r.referido}`}
                  acciones={[
                    r.status === 'pagado'
                      ? {
                          texto: 'Deshacer la entrega',
                          onClick: () => acciones.marcarRecompensa(r, false),
                          disabled: acciones.ocupado === `ref:${r.id}`,
                        }
                      : {
                          texto: r.sale_id ? 'Marcar recompensa entregada' : 'Aún no ha comprado',
                          onClick: () => acciones.marcarRecompensa(r, true),
                          disabled: !r.sale_id || acciones.ocupado === `ref:${r.id}`,
                        },
                  ]}
                />
              </td>
            </tr>
          ))}
        </Tabla>
      </div>
    </Plegado>
  )
}

const CAMPO =
  'mt-1 min-h-11 w-full rounded-md border border-border bg-card px-3 py-2 text-base text-foreground placeholder:text-muted-foreground focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500 sm:min-h-9 sm:text-sm'

export function RecompensaReferidos({
  tenant,
  inicial,
  onGuardada,
}: {
  tenant: string
  inicial: ConfigReferidos
  onGuardada: () => void
}) {
  const [config, setConfig] = useState(inicial)
  const [guardando, setGuardando] = useState(false)
  // Aprobar una reseña recarga los datos: solo se pisa lo escrito cuando cambia lo guardado de verdad.
  const guardada = JSON.stringify(inicial)
  useEffect(() => setConfig(JSON.parse(guardada) as ConfigReferidos), [guardada])

  const guardar = async () => {
    setGuardando(true)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/students/referrals`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          activa: config.activa,
          enlace_base: config.enlace_base?.trim() || null,
          recompensa_momento: config.recompensa_momento,
          recompensa_descripcion: config.recompensa_descripcion?.trim() || null,
        }),
      })
      const j = await res.json().catch(() => ({}))
      if (!res.ok) {
        toast.error(j.error || 'No se pudo guardar la recompensa.')
        return
      }
      toast.success('Recompensa guardada')
      onGuardada()
    } catch {
      toast.error('Error de conexión. Inténtalo de nuevo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Plegado
      titulo="Recompensa por traer a alguien"
      resumen={inicial.activa ? ['Activa', inicial.recompensa_descripcion].filter(Boolean).join(' · ') : 'Desactivada'}
    >
      <div className="grid gap-4 p-4 lg:grid-cols-2">
        <label className="block text-xs text-muted-foreground lg:col-span-2">
          Qué se lleva el cliente (opcional)
          <input
            value={config.recompensa_descripcion ?? ''}
            onChange={(e) => setConfig({ ...config, recompensa_descripcion: e.target.value || null })}
            maxLength={300}
            placeholder="Ej.: un mes gratis en la siguiente formación"
            className={CAMPO}
          />
        </label>
        <label className="block text-xs text-muted-foreground">
          Cuándo se la lleva
          <select
            value={config.recompensa_momento}
            onChange={(e) => setConfig({ ...config, recompensa_momento: e.target.value as MomentoRecompensa })}
            className={CAMPO}
          >
            {MOMENTOS_RECOMPENSA.map((m) => (
              <option key={m} value={m}>
                {ETIQUETAS_MOMENTO_RECOMPENSA[m]}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs text-muted-foreground">
          Página a la que llega quien recomiendan
          <input
            value={config.enlace_base ?? ''}
            onChange={(e) => setConfig({ ...config, enlace_base: e.target.value || null })}
            placeholder="https://tu-formacion.example/formulario"
            className={CAMPO}
          />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-3 lg:col-span-2">
          <label className="flex min-h-11 items-center gap-2 text-sm text-foreground sm:min-h-9">
            <input
              type="checkbox"
              checked={config.activa}
              onChange={(e) => setConfig({ ...config, activa: e.target.checked })}
              className="h-4 w-4 accent-brand-600"
            />
            Los clientes pueden recomendar con su enlace
          </label>
          <Button onClick={guardar} disabled={guardando}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground lg:col-span-2">
          Si el código es de una colaboradora activa, cuenta como venta de la colaboradora, no como referido.
        </p>
      </div>
    </Plegado>
  )
}
