'use client'

import { useMemo, useState } from 'react'

import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { normalizeText } from '@/components/ui/search-box'
import { catalogoParaRoles, MAX_PANTALLAS_POR_LECCION, type PantallaFormacion } from '@/lib/formacion/pantallas'

/**
 * Selector de pantallas de una lección: todos los paneles de la app, agrupados por departamento y filtrados por el
 * público del curso. Se usa dentro del editor de la lección.
 */
export function SelectorPantallas({
  value,
  onChange,
  roles,
}: {
  value: string[]
  onChange: (next: string[]) => void
  /** Público del curso: solo se ofrecen las pantallas que ese perfil puede abrir. Vacío = todo el equipo. */
  roles: readonly (string | null | undefined)[]
}) {
  const [busqueda, setBusqueda] = useState('')
  const catalogo = useMemo(() => catalogoParaRoles(roles), [roles])

  const grupos = useMemo(() => {
    const q = normalizeText(busqueda)
    const visibles = q ? catalogo.filter((p) => normalizeText(`${p.label} ${p.grupo}`).includes(q)) : catalogo
    const porGrupo = new Map<string, PantallaFormacion[]>()
    for (const p of visibles) {
      const lista = porGrupo.get(p.grupo) ?? []
      lista.push(p)
      porGrupo.set(p.grupo, lista)
    }
    return [...porGrupo.entries()]
  }, [catalogo, busqueda])

  const alternar = (href: string) => {
    if (value.includes(href)) return onChange(value.filter((v) => v !== href))
    // El tope es el mismo que valida la API y la BD: no dejar elegir una lista que no se podrá guardar.
    if (value.length >= MAX_PANTALLAS_POR_LECCION) return
    onChange([...value, href])
  }

  return (
    <div className="space-y-2">
      <Input value={busqueda} placeholder="Buscar un panel…" onChange={(e) => setBusqueda(e.target.value)} />
      <div className="max-h-56 space-y-3 overflow-y-auto rounded-md border border-border p-2">
        {grupos.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">Ningún panel coincide con la búsqueda.</p>
        ) : (
          grupos.map(([grupo, pantallas]) => (
            <div key={grupo} className="space-y-0.5">
              <p className="px-1 text-2xs font-semibold text-muted-foreground">{grupo}</p>
              {pantallas.map((p) => (
                <label
                  key={p.href}
                  className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 text-sm text-foreground hover:bg-muted"
                >
                  <Checkbox checked={value.includes(p.href)} onCheckedChange={() => alternar(p.href)} />
                  <span className="truncate">{p.label}</span>
                </label>
              ))}
            </div>
          ))
        )}
      </div>
      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
        <span>
          {value.length === 0
            ? 'Sin pantallas: la lección se queda en el vídeo y los documentos.'
            : `${value.length} ${value.length === 1 ? 'pantalla elegida' : 'pantallas elegidas'}`}
        </span>
        {value.length > 0 && (
          <button type="button" className="hover:text-foreground" onClick={() => onChange([])}>
            Quitar todas
          </button>
        )}
      </div>
    </div>
  )
}
