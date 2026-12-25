import { createClient } from '@supabase/supabase-js'
import { DEFAULT_BUSINESS_CONTEXT } from '@/lib/ctas'

// Lectura server-side de app_settings (kv, por subcuenta). Usa service-role (salta RLS).
function svc() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
}

async function readKey(key: string, tenantId: string): Promise<string> {
  const { data } = await svc()
    .from('app_settings')
    .select('value')
    .eq('key', key)
    .eq('tenant_id', tenantId)
    .maybeSingle()
  const v = (data?.value as { prompt?: string } | null)?.prompt
  return typeof v === 'string' ? v : ''
}

// Prompt de estilo general para la generación de guiones (propios y de competencia).
export async function readStylePrompt(tenantId: string): Promise<string> {
  return readKey('ig_style_prompt', tenantId)
}

// Contexto de negocio (modelo + avatares + funnel). Si está vacío, el por defecto.
export async function readBusinessContext(tenantId: string): Promise<string> {
  return (await contextoPropio(tenantId)) || DEFAULT_BUSINESS_CONTEXT
}

/** Lo que la subcuenta escribió sobre su negocio, o '' si nadie lo ha rellenado. La plantilla con corchetes no cuenta. */
export async function contextoPropio(tenantId: string): Promise<string> {
  // Se puede escribir en dos pantallas (Contenido y Datos de empresa): vale lo último que se guardó en cualquiera.
  const [contenido, empresa] = await Promise.all([
    svc()
      .from('app_settings')
      .select('value, updated_at')
      .eq('key', 'ig_business_context')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
    svc()
      .from('integration_settings')
      .select('value, updated_at')
      .eq('key', 'IG_BUSINESS_CONTEXT')
      .eq('tenant_id', tenantId)
      .maybeSingle(),
  ])
  const escrito = [
    { texto: (contenido.data?.value as { prompt?: string } | null)?.prompt, fecha: contenido.data?.updated_at },
    { texto: empresa.data?.value as string | null | undefined, fecha: empresa.data?.updated_at },
  ]
    .map((e) => ({ texto: typeof e.texto === 'string' ? e.texto.trim() : '', fecha: String(e.fecha ?? '') }))
    .filter((e) => e.texto && e.texto !== DEFAULT_BUSINESS_CONTEXT.trim())
    .sort((a, b) => b.fecha.localeCompare(a.fecha))
  return escrito[0]?.texto ?? ''
}

/** Cómo cierra sus vídeos esta subcuenta («Comenta GUÍA y te la envío»), o '' si no lo ha dicho. */
export async function llamadaPropia(tenantId: string): Promise<string> {
  return (await readKey('ig_cta', tenantId)).trim()
}

/**
 * Contexto para la IA. Sin descripción escrita usa los productos activos: la plantilla con corchetes le hacía inventarse
 * el negocio.
 */
export async function contextoParaIA(tenantId: string): Promise<string> {
  const propio = await contextoPropio(tenantId)
  if (propio) return propio
  const { data } = await svc()
    .from('products')
    .select('name')
    .eq('tenant_id', tenantId)
    .eq('is_active', true)
    .order('name')
    .limit(10)
  const nombres = (data ?? []).map((p) => p.name).filter(Boolean)
  return `NEGOCIO: ${nombres.length ? `vende ${nombres.join(', ')}` : 'sin describir'}. No hay más datos: no supongas a qué se dedica, qué incluye ni qué resultados da.`
}
