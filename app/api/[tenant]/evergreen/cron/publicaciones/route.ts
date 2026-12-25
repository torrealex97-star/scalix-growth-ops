import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { publicarLoPendiente } from '@/lib/content/publicaciones'

export const runtime = 'nodejs'
export const maxDuration = 60

// Publica a su hora lo que ya está aprobado, de todas las subcuentas. Vercel Cron la llama cada 15 minutos; sin nada
// pendiente es una sola lectura indexada. Cada fila lleva su subcuenta y sus credenciales.
export async function GET(req: NextRequest) {
  const auth = req.headers.get('authorization')
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  try {
    return NextResponse.json({ ok: true, ...(await publicarLoPendiente(sb, Date.now() + 30_000)) })
  } catch (e) {
    console.error('[cron/publicaciones]', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'No se pudo publicar lo pendiente' }, { status: 500 })
  }
}
