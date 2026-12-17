'use client'

import { useState } from 'react'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'

/** Trae de GHL los DM de Instagram y TikTok. Cada pulsación avanza el histórico; después sigue solo cada día. */
export default function ImportarDm({ onImportado }: { onImportado: () => void }) {
  const tenant = useTenant()
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<string | null>(null)

  async function importar() {
    setOcupado(true)
    setMensaje(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/sincronizar`, { method: 'POST' })
      const r = await res.json().catch(() => ({}))
      if (!res.ok) return setMensaje(r.error ?? 'No se pudo importar')
      const vistas = (r.cuentasAjenas ?? []).join(', ')
      if (r.sinCuentas)
        return setMensaje(
          'Falta indicar tus cuentas en Integraciones › GoHighLevel; no se ha importado nada.' +
            (vistas ? ` Cuentas vistas en GHL: ${vistas}.` : ' No se ha visto ninguna cuenta identificable.')
        )
      setMensaje(
        `${formatNumber(r.revisadas)} conversaciones revisadas, ${formatNumber(r.conDm)} con DM.` +
          (r.pendiente ? ' Quedan más: pulsa otra vez.' : ' Al día.') +
          (vistas ? ` Cuentas no incluidas: ${vistas}.` : '')
      )
      onImportado()
    } catch {
      setMensaje('No se pudo importar')
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={importar}
        disabled={ocupado}
        className="rounded-md border border-border px-3 py-1 text-xs font-medium text-foreground hover:bg-muted/40 disabled:opacity-50"
      >
        {ocupado ? 'Importando…' : 'Importar DM de GHL'}
      </button>
      {mensaje && (
        <span role="status" className="text-xs text-muted-foreground">
          {mensaje}
        </span>
      )}
    </div>
  )
}
