'use client'

import { useState } from 'react'
import { toast } from 'sonner'
import { Estado } from '@/components/cobros/tabla'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { guardarAjustes } from './guardar'
import { Apartado, Aviso, BotonCopiar, Ficha } from './piezas'

/** 64 hex aleatorios generados en el navegador: la clave no pasa por ningún servidor hasta guardarla. */
function generarClave(): string {
  const b = new Uint8Array(32)
  crypto.getRandomValues(b)
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('')
}

export function FichaHerramienta({
  tenant,
  guardada,
  onCambio,
}: {
  tenant: string
  guardada: boolean
  onCambio: () => Promise<void>
}) {
  const [valor, setValor] = useState('')
  const [lista, setLista] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const url = `${window.location.origin}/api/${tenant}/evergreen/tracking/events`

  const guardar = async () => {
    const v = valor.trim()
    if (v.length < 24) return void toast.error('La clave necesita al menos 24 caracteres. Usa «Generar».')
    setGuardando(true)
    try {
      await guardarAjustes(tenant, { TRACKING_INGEST_KEY: v })
      setLista(true)
      toast.success('Clave guardada')
      await onCambio()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se ha podido guardar')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Ficha
      titulo="Otra herramienta"
      queEs="Para que n8n, Make o tu propio servidor manden datos a la app. Tus webs no la necesitan: si no usas ninguna, déjalo así."
    >
      <Apartado titulo="1. Crea la clave">
        <Estado tono={guardada ? 'marca' : 'gris'}>{guardada ? 'Clave guardada' : 'Sin clave'}</Estado>
        {guardada && !valor && (
          <p className="text-xs text-muted-foreground">
            Por seguridad no se vuelve a mostrar. Si la has perdido, genera otra y cámbiala también en la herramienta.
          </p>
        )}
        <Input
          type="text"
          autoComplete="off"
          data-lpignore="true"
          className="font-mono text-xs"
          placeholder="Pulsa «Generar» o pega la tuya"
          value={valor}
          onChange={(e) => {
            setValor(e.target.value)
            setLista(false)
          }}
          aria-label="Clave para la herramienta"
        />
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setValor(generarClave())
              setLista(false)
            }}
          >
            Generar
          </Button>
          <BotonCopiar texto={valor} />
          <Button type="button" size="sm" onClick={() => void guardar()} disabled={guardando || lista || !valor.trim()}>
            Guardar
          </Button>
        </div>
        {valor && <Aviso>Cópiala antes de cerrar: después no se puede volver a ver.</Aviso>}
      </Apartado>
      <Apartado titulo="2. Pégala en la herramienta">
        <p className="text-xs text-muted-foreground">Haz una petición POST a esta dirección:</p>
        <code className="block break-all rounded-md border border-border bg-foreground/[0.03] p-3 text-xs">{url}</code>
        <BotonCopiar texto={url}>Copiar dirección</BotonCopiar>
        <p className="text-xs text-muted-foreground">
          con la cabecera <code>Authorization: Bearer</code> seguida de la clave.
        </p>
      </Apartado>
      <Apartado titulo="3. Pruébala">
        <p className="text-xs text-muted-foreground">
          Si responde 401, las dos claves no son iguales: vuelve a pegarla en la herramienta.
        </p>
      </Apartado>
    </Ficha>
  )
}
