import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { requireTenant } from '@/lib/auth/requireTenant'
import { getTenantConfig } from '@/lib/config'
import {
  DESTINO_ENTREGA,
  EVENTOS_INTERNOS,
  EVENTOS_INTERNOS_LISTA,
  NOMBRES_POR_DEFECTO,
  PLATAFORMAS,
  esEventoInterno,
  esPlataforma,
  validarNombrePersonalizado,
} from '@/lib/conversiones/catalogo'
import { destinosExtra, estadoConversiones } from '@/lib/conversiones/config'
import { contarPerfil } from '@/lib/conversiones/perfil'
import { despacharConversion } from '@/lib/conversiones/despacho'
import { leerTodas } from '@/lib/supabase/paginate'

export const runtime = 'nodejs'

// GET  /api/[tenant]/evergreen/settings/integraciones/conversiones
//   Estado de las conversiones desde la app: qué plataformas están configuradas y activas, qué claves faltan
//   (solo nombres, nunca valores), el catálogo de eventos con su nombre en cada plataforma y los envíos de los
//   últimos 7 días por destino.
// POST /api/[tenant]/evergreen/settings/integraciones/conversiones
//   { plataforma, evento, testEventCode?, nombrePersonalizado? }
//   Envío de PRUEBA con un contacto ficticio. Meta y TikTok exigen el código TEST de su herramienta de eventos de
//   prueba (con él, la plataforma no lo cuenta en producción); Google Ads solo VALIDA la petición, no crea nada.
//   Funciona con el interruptor general apagado: sirve justo para verificar antes de encenderlo.
// Solo admin/director, con el tenant de la sesión.
const ROLES = ['admin', 'director']
const SIETE_DIAS_MS = 7 * 86_400_000

type Cuerpo = { plataforma?: unknown; evento?: unknown; testEventCode?: unknown; nombrePersonalizado?: unknown }

export async function GET(req: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!ROLES.includes(auth.role || '')) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  // ?perfil=1 → solo el recuento de quién encaja (30 días). Aparte y a petición: lee respuestas de formulario.
  if (new URL(req.url).searchParams.get('perfil') === '1') {
    const perfil = await contarPerfil(sb, auth.tenantId)
    if (!perfil) return NextResponse.json({ error: 'No se ha podido contar quién encaja' }, { status: 500 })
    return NextResponse.json({ perfil })
  }

  const cfg = await getTenantConfig(auth.tenantId)
  const desde = new Date(Date.now() - SIETE_DIAS_MS).toISOString()
  const { data, error } = await leerTodas(() =>
    sb
      .from('delivery_attempts')
      .select('destination, status')
      .eq('tenant_id', auth.tenantId)
      .in('destination', Object.values(DESTINO_ENTREGA))
      .gte('sent_at', desde)
      .order('id')
  )

  // Si el rastro no se puede leer se dice (`envios7d: null`); un fallo de lectura no es «0 envíos».
  const envios7d = error
    ? null
    : Object.fromEntries(
        Object.entries(DESTINO_ENTREGA).map(([plataforma, destino]) => {
          const filas = (data ?? []).filter((f) => f.destination === destino)
          return [
            plataforma,
            {
              aceptados: filas.filter((f) => f.status === 'accepted').length,
              fallidos: filas.filter((f) => f.status === 'failed').length,
            },
          ]
        })
      )

  // Registro del barrido (conversion_envios): por plataforma y estado, últimos 7 días. Si no se puede leer, null.
  const registro = await leerTodas(() =>
    sb
      .from('conversion_envios')
      .select('plataforma, estado')
      .eq('tenant_id', auth.tenantId)
      .gte('ultimo_intento', desde)
      .order('id')
  )
  const barrido7d = registro.error
    ? null
    : Object.fromEntries(
        PLATAFORMAS.map((p) => {
          const filas = (registro.data ?? []).filter((f) => f.plataforma === p)
          const n = (e: string) => filas.filter((f) => f.estado === e).length
          return [p, { enviados: n('enviado'), fallidos: n('fallido'), omitidos: n('omitido') }]
        })
      )

  return NextResponse.json({
    estado: estadoConversiones(cfg),
    erroresDestinosExtra: destinosExtra(cfg).errores,
    barrido7d,
    eventos: EVENTOS_INTERNOS_LISTA.map((ev) => ({
      id: ev,
      etiqueta: EVENTOS_INTERNOS[ev].etiqueta,
      descripcion: EVENTOS_INTERNOS[ev].descripcion,
      conValor: EVENTOS_INTERNOS[ev].conValor,
      nombres: NOMBRES_POR_DEFECTO[ev],
    })),
    envios7d,
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const auth = await requireTenant(tenant)
  if ('error' in auth) return auth.error
  if (!ROLES.includes(auth.role || '')) return NextResponse.json({ error: 'No autorizado' }, { status: 403 })

  const body = (await request.json().catch(() => null)) as Cuerpo | null
  if (!body || !esPlataforma(body.plataforma) || !esEventoInterno(body.evento)) {
    return NextResponse.json({ error: 'plataforma o evento no válidos' }, { status: 400 })
  }
  const plataforma = body.plataforma
  const evento = body.evento

  let nombrePersonalizado: string | undefined
  if (body.nombrePersonalizado !== undefined && body.nombrePersonalizado !== '') {
    const problema = validarNombrePersonalizado(body.nombrePersonalizado)
    if (problema) return NextResponse.json({ error: problema }, { status: 400 })
    nombrePersonalizado = body.nombrePersonalizado as string
  }

  const codigo = typeof body.testEventCode === 'string' ? body.testEventCode.trim() : ''
  if (plataforma !== 'google_ads' && !/^TEST[A-Za-z0-9]{1,30}$/.test(codigo)) {
    return NextResponse.json(
      {
        error: 'Falta el código de prueba (empieza por TEST) de la herramienta de eventos de prueba de la plataforma.',
      },
      { status: 400 }
    )
  }

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { resultados } = await despacharConversion({
    sb,
    tenantId: auth.tenantId,
    consentimiento: 'concedido',
    destinos: [plataforma],
    prueba:
      plataforma === 'meta' ? { metaTestCode: codigo } : plataforma === 'tiktok' ? { tiktokTestCode: codigo } : {},
    entrada: {
      evento,
      nombrePersonalizado,
      eventId: `prueba_${evento}_${Date.now()}`,
      ocurrioEn: new Date(),
      url: null,
      // Contacto ficticio: nunca se envían datos reales en una prueba.
      contacto: { email: 'prueba.conversiones@example.com', phone: '+34600000000', externalId: 'prueba' },
      clics: {},
      valor: EVENTOS_INTERNOS[evento].conValor ? { importe: 1, moneda: 'EUR' } : null,
    },
  })
  return NextResponse.json({ resultado: resultados[0] })
}
