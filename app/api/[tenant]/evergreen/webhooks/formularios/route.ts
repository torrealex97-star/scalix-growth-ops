import { NextRequest } from 'next/server'
import { procesarFormularioExterno } from '@/lib/forms/entrada-externa'

export const runtime = 'nodejs'
export const maxDuration = 10

// POST /api/[tenant]/evergreen/webhooks/formularios?formulario=<nombre>
// Envíos de formularios de cualquier herramienta. Secreto por subcuenta (FORMULARIOS_WEBHOOK_SECRET) en `x-form-secret`.
export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  return procesarFormularioExterno({ req, params })
}
