'use client'

// TABLA DE FACTURAS, la misma en Facturas y en Gestoría. La fila entera abre el archivo: el almacén es privado, así que
// se pide un enlace de vida corta al pulsar (nunca un <a> con la ruta guardada, que no abre nada).

import { toast } from 'sonner'
import { FilaFicha, FilaVacia, Persona, Tabla } from '@/components/cobros/tabla'
import { openSignedStorageFile } from '@/lib/storage/signed-url'
import { formatCurrency, formatDate } from '@/lib/utils'

export const CATEGORIA_GASTO: Record<string, string> = {
  cogs: 'Costes directos',
  sueldos: 'Sueldos',
  comisiones: 'Comisiones',
  publicidad: 'Publicidad',
  herramientas: 'Herramientas',
  eventos: 'Eventos',
  impuestos: 'Impuestos',
  otros: 'Otros',
}
export const nombreCategoria = (c: string) => CATEGORIA_GASTO[c] || c

export type Factura = {
  id: string
  concept: string
  category: string
  amount: number | string
  expense_date: string | null
  counterparty: string | null
  invoice_url: string | null
}

const abrir = (ruta: string) =>
  void openSignedStorageFile('facturas', ruta, (m) => toast.error('No se pudo abrir la factura', { description: m }))

export function TablaFacturas({ facturas, vacio }: { facturas: Factura[]; vacio: string }) {
  return (
    <Tabla columnas={['Factura', 'Categoría', 'Fecha', 'Importe']} minimo="min-w-[560px]">
      {!facturas.length && <FilaVacia columnas={4}>{vacio}</FilaVacia>}
      {facturas.map((f) => {
        const alPulsar = f.invoice_url ? () => abrir(f.invoice_url!) : undefined
        return (
          <FilaFicha key={f.id} href={null} onAbrir={alPulsar}>
            <td className="max-w-80 p-3">
              <Persona href={null} onAbrir={alPulsar} nombre={f.concept} detalle={f.counterparty || 'Sin proveedor'} />
            </td>
            <td className="p-3 text-muted-foreground">{nombreCategoria(f.category)}</td>
            <td className="p-3 whitespace-nowrap text-muted-foreground">
              {f.expense_date ? formatDate(f.expense_date) : '—'}
            </td>
            <td className="p-3 font-medium tabular-nums">{formatCurrency(Number(f.amount || 0))}</td>
          </FilaFicha>
        )
      })}
    </Tabla>
  )
}
