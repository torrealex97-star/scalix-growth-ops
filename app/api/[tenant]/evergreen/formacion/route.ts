import { NextRequest, NextResponse } from 'next/server'

import { ROLE_LABELS } from '@/lib/auth/permissions'
import { requirePantalla } from '@/lib/auth/requirePantalla'
import { CURSO_ESTANDAR } from '@/lib/formacion/curso-estandar'
import { gestionFormacion, puedeGestionarCurso, type GestionFormacion } from '@/lib/formacion/gestion'
import { pantallaVisibleParaRol, validarPantallas } from '@/lib/formacion/pantallas'
import { MAX_SOPS_POR_LECCION, validarSop } from '@/lib/formacion/recurso'
import { departamentosDe, servicioFormacion } from '@/lib/formacion/servicio'
import { parsearVideo } from '@/lib/formacion/video'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

// Formación del equipo (SOPs y vídeos por rol). Contenido POR SUBCUENTA. Lectura: cualquier miembro (pantalla
// universal), y cada persona ve los cursos de su rol; quien administra la subcuenta ve todos. Escritura: quien
// administra ESTA subcuenta y cada manager en los cursos de su departamento (`lib/formacion/gestion.ts`). El cliente es service-role, así que `tenant_id` va explícito en TODAS las consultas
// (es la única barrera entre subcuentas).

const MAX_CURSOS = 100
const MAX_LECCIONES = 1000
const ROLES_VALIDOS = new Set(Object.keys(ROLE_LABELS))
const SEED_ESTANDAR = 'estandar'

const texto = (v: unknown, max: number): string | null => {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t.length > 0 && t.length <= max ? t : null
}
const opcional = (v: unknown, max: number): string | null | undefined => {
  if (v === undefined) return undefined
  if (v === null || (typeof v === 'string' && v.trim() === '')) return null
  return texto(v, max) ?? undefined
}
const esUuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)

/** Público del curso: vacío/ausente = todo el equipo; si no, solo roles que existen. `'invalido'` si algo no cuadra. */
const publicoDe = (v: unknown): string[] | null | 'invalido' => {
  if (v === undefined || v === null) return null
  if (!Array.isArray(v)) return 'invalido'
  const roles = [...new Set(v)]
  if (roles.length === 0) return null
  if (roles.length > 20 || roles.some((r) => typeof r !== 'string' || !ROLES_VALIDOS.has(r))) return 'invalido'
  return roles as string[]
}

/** Qué formación gestiona quien llama. El departamento solo se lee si es manager: nadie más paga esa consulta. */
async function gestionDe(t: {
  administraTenant: boolean
  rolGlobal: string | null
  userId: string
}): Promise<{ gestion: GestionFormacion | null } | { error: NextResponse }> {
  // Se mira el rol SIN recortar: un director invitado aquí como miembro se queda en `manager`, pero no dirige nada.
  let departamentos: string[] | null = null
  if (!t.administraTenant && t.rolGlobal === 'manager') {
    const d = await departamentosDe(t.userId)
    if (!d.ok) {
      console.error('[formacion] departamento:', d.mensaje)
      return { error: NextResponse.json({ error: 'No se pudo comprobar tu departamento' }, { status: 500 }) }
    }
    departamentos = d.departamentos
  }
  return { gestion: gestionFormacion({ administra: t.administraTenant, rol: t.rolGlobal, departamentos }) }
}

export async function GET(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requirePantalla(tenant, '/formacion')
  if ('error' in t) return t.error
  const sb = servicioFormacion()
  // `?resumen=1`: lo que necesita la tarjeta del dashboard (títulos y orden), sin descripciones ni enlaces.
  const resumen = req.nextUrl.searchParams.get('resumen') === '1'
  const g = await gestionDe(t)
  if ('error' in g) return g.error
  const gestion = g.gestion
  // `?gestionar=1`: ve los cursos que puede editar (todos si administra, los de su departamento si es manager). Sin él, todo el mundo,
  // administradores incluidos, ve únicamente la formación de su propio rol: un admin no debe ver como suyo el curso de
  // las colaboradoras.
  const gestionar = !!gestion && req.nextUrl.searchParams.get('gestionar') === '1'

  let cursosQ = sb
    .from('training_courses')
    .select(resumen ? 'id, position' : 'id, title, description, position, audience_roles, seed_key')
    .eq('tenant_id', t.tenantId)
    .order('position', { ascending: true })
    .order('created_at', { ascending: true })
    .order('id', { ascending: true })
    .limit(MAX_CURSOS)
  // El rol sale de la sesión (nunca del cliente) y solo se usa si tiene la forma de una clave de rol.
  const rol = t.role && /^[a-z_]+$/.test(t.role) ? t.role : null
  // Solo el modo «gestionar» de un administrador ve todo; la pantalla normal y la tarjeta (`resumen`) son «lo que me
  // toca a mí» y filtran por el rol de cada persona, administradores incluidos.
  if (!gestionar || resumen) {
    cursosQ = rol ? cursosQ.or(`audience_roles.is.null,audience_roles.cs.{${rol}}`) : cursosQ.is('audience_roles', null)
  } else if (gestion?.roles) {
    cursosQ = cursosQ.containedBy('audience_roles', gestion.roles)
  }
  const cursos = await cursosQ
  if (cursos.error) {
    console.error('[formacion] GET cursos:', cursos.error.message)
    return NextResponse.json({ error: 'No se pudo cargar la formación' }, { status: 500 })
  }
  let filasCursos = (cursos.data ?? []) as unknown as { id: string; audience_roles?: string[] | null }[]
  // `{}` está «contenido» en cualquier lista, pero significa «todo el equipo»: eso no es de un departamento.
  if (gestionar && !resumen && gestion)
    filasCursos = filasCursos.filter((c) => puedeGestionarCurso(gestion, c.audience_roles))
  const idsCursos = filasCursos.map((c) => c.id)

  // Sin cursos visibles no hay nada que leer: una sola consulta en vez de tres. Es el caso más común (la tarjeta
  // del dashboard lo pide en cada carga de cada rol).
  if (idsCursos.length === 0) {
    return NextResponse.json({ cursos: [], lecciones: [], hechas: [], puedeEditar: !!gestion, gestion })
  }

  const [lecciones, progreso] = await Promise.all([
    sb
      .from('training_lessons')
      .select(
        resumen
          ? 'id, course_id, title, position'
          : 'id, course_id, title, description, video_url, video_provider, panel_hrefs, position'
      )
      .eq('tenant_id', t.tenantId)
      .in('course_id', idsCursos)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(MAX_LECCIONES),
    sb
      .from('training_progress')
      .select('lesson_id')
      .eq('tenant_id', t.tenantId)
      .eq('user_id', t.userId)
      .limit(MAX_LECCIONES),
  ])
  const fallo = lecciones.error ?? progreso.error
  if (fallo) {
    console.error('[formacion] GET:', fallo.message)
    return NextResponse.json({ error: 'No se pudo cargar la formación' }, { status: 500 })
  }
  // SOPs (enlaces a documentos) de las lecciones visibles. El modo ligero de la tarjeta no los necesita. Se piden por
  // subcuenta y se filtran aquí por las lecciones visibles: un `.in('lesson_id', …)` con cientos de ids revienta el
  // límite de longitud de la URL de PostgREST. Están acotados (máx. MAX_SOPS_POR_LECCION por lección).
  let recursos: unknown[] = []
  const idsLecciones = new Set(((lecciones.data ?? []) as unknown as { id: string }[]).map((l) => l.id))
  if (!resumen && idsLecciones.size > 0) {
    const sops = await sb
      .from('training_resources')
      .select('id, lesson_id, title, url, position')
      .eq('tenant_id', t.tenantId)
      .order('position', { ascending: true })
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
      .limit(MAX_LECCIONES * MAX_SOPS_POR_LECCION)
    if (sops.error) {
      console.error('[formacion] GET sops:', sops.error.message)
      return NextResponse.json({ error: 'No se pudo cargar la formación' }, { status: 500 })
    }
    recursos = ((sops.data ?? []) as unknown as { lesson_id: string }[]).filter((r) => idsLecciones.has(r.lesson_id))
  }
  // A cada persona se le sirven solo las pantallas que su rol puede abrir: la lección lleva a paneles de SU menú, no a
  // enlaces que la reboten a su inicio a mitad de la formación. Quien administra la subcuenta las ve todas, y también un
  // manager al gestionar: si se le ocultaran, al guardar la lección las borraría.
  const filasLecciones = (
    (lecciones.data ?? []) as unknown as (Record<string, unknown> & {
      panel_hrefs?: string[] | null
    })[]
  ).map((l) =>
    l.panel_hrefs && rol && !t.administraTenant && !gestionar
      ? { ...l, panel_hrefs: l.panel_hrefs.filter((h) => pantallaVisibleParaRol(h, rol)) }
      : l
  )
  return NextResponse.json({
    cursos: filasCursos,
    lecciones: filasLecciones,
    recursos,
    hechas: (progreso.data ?? []).map((p) => (p as { lesson_id: string }).lesson_id),
    puedeEditar: !!gestion,
    gestion,
  })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params
  const t = await requirePantalla(tenant, '/formacion')
  if ('error' in t) return t.error
  const g = await gestionDe(t)
  if ('error' in g) return g.error
  const gestion = g.gestion
  if (!gestion) {
    return NextResponse.json(
      { error: 'Solo administración y el manager de cada departamento pueden editar la formación' },
      { status: 403 }
    )
  }
  let body: Record<string, unknown>
  try {
    body = (await req.json()) as Record<string, unknown>
  } catch {
    return NextResponse.json({ error: 'Petición no válida' }, { status: 400 })
  }
  const sb = servicioFormacion()
  const ahora = new Date().toISOString()
  const error = (msg: string, status = 400) => NextResponse.json({ error: msg }, { status })
  const fallaBD = (ctx: string, e: { message: string }) => {
    console.error(`[formacion] ${ctx}:`, e.message)
    return error('No se pudo guardar el cambio', 500)
  }

  // Siguiente posición = máxima actual + 1, dentro del ámbito (subcuenta para cursos, curso para lecciones).
  // Dos altas simultáneas pueden empatar: el listado desempata por fecha e id, así que el orden sigue siendo estable.
  const siguientePosicion = async (
    tabla: 'training_courses' | 'training_lessons',
    cursoId?: string
  ): Promise<number | null> => {
    let q = sb.from(tabla).select('position').eq('tenant_id', t.tenantId)
    if (cursoId) q = q.eq('course_id', cursoId)
    const { data, error: posErr } = await q.order('position', { ascending: false }).limit(1)
    // Un fallo se leía como «posición 0» y duplicaba el orden de los cursos/lecciones.
    if (posErr) {
      console.error('[formacion] siguiente posición:', posErr.message)
      return null
    }
    return ((data?.[0] as { position?: number } | undefined)?.position ?? -1) + 1
  }

  // Valida el enlace y devuelve la forma embebible canónica (nunca se guarda la cadena del usuario tal cual).
  const videoDe = (raw: unknown): { url: string | null; proveedor: string | null } | 'invalido' => {
    const crudo = opcional(raw, 600)
    if (crudo === undefined) return 'invalido'
    if (crudo === null) return { url: null, proveedor: null }
    const v = parsearVideo(crudo)
    return v ? { url: v.embedUrl, proveedor: v.proveedor } : 'invalido'
  }
  const ERR_SOP = 'El SOP necesita un nombre (hasta 120 caracteres) y un enlace https válido.'
  const ERR_VIDEO = 'Enlace de vídeo no admitido. Usa YouTube, Loom, Wistia, Vimeo o Bunny (https).'
  const ERR_PUBLICO = 'El público del curso no es válido.'
  // Las pantallas salen del catálogo de la app (`lib/formacion/pantallas.ts`), nunca de una ruta inventada por el cliente.
  const ERR_PANTALLAS = 'Las pantallas de la lección no son válidas.'

  // Un manager solo toca cursos de su departamento. Se comprueba una vez aquí, antes de cualquier acción: se llega al
  // curso desde lo que se quiere cambiar (SOP → lección → curso) y se mira su público actual.
  const ERR_AMBITO = 'Solo puedes gestionar la formación de los roles de tu departamento.'
  if (gestion.roles !== null) {
    const buscar = async (tabla: 'training_resources' | 'training_lessons' | 'training_courses', id: unknown) => {
      if (!esUuid(id)) return { fila: null, fallo: null }
      const campo = {
        training_resources: 'lesson_id',
        training_lessons: 'course_id',
        training_courses: 'audience_roles',
      }
      const { data, error: errBD } = await sb
        .from(tabla)
        .select(campo[tabla])
        .eq('tenant_id', t.tenantId)
        .eq('id', id)
        .maybeSingle()
      return { fila: data as unknown as Record<string, unknown> | null, fallo: errBD }
    }
    const accion = String(body.action)
    if (accion === 'curso_estandar') return error(ERR_AMBITO, 403)
    if (accion !== 'crear_curso') {
      let leccionId: unknown = accion === 'crear_sop' ? body.lessonId : body.id
      let cursoId: unknown = accion === 'crear_leccion' ? body.courseId : body.id
      if (accion === 'editar_sop' || accion === 'borrar_sop') {
        const sop = await buscar('training_resources', body.id)
        if (sop.fallo) return fallaBD('ambito_sop', sop.fallo)
        if (!sop.fila) return error('SOP no encontrado', 404)
        leccionId = sop.fila.lesson_id
      }
      if (accion.endsWith('_sop') || accion === 'editar_leccion' || accion === 'borrar_leccion') {
        const leccion = await buscar('training_lessons', leccionId)
        if (leccion.fallo) return fallaBD('ambito_leccion', leccion.fallo)
        if (!leccion.fila) return error('Lección no encontrada', 404)
        cursoId = leccion.fila.course_id
      }
      const curso = await buscar('training_courses', cursoId)
      if (curso.fallo) return fallaBD('ambito_curso', curso.fallo)
      if (!curso.fila) return error('Curso no encontrado', 404)
      if (!puedeGestionarCurso(gestion, curso.fila.audience_roles as string[] | null)) return error(ERR_AMBITO, 403)
    }
    // Y el público que deja puesto también tiene que ser suyo: ni «todo el equipo» ni roles de otro departamento.
    if (accion === 'crear_curso' || (accion === 'editar_curso' && 'audienceRoles' in body)) {
      const publico = publicoDe(body.audienceRoles)
      if (publico === 'invalido') return error(ERR_PUBLICO)
      if (!puedeGestionarCurso(gestion, publico)) return error(ERR_AMBITO, 403)
    }
  }

  switch (body.action) {
    case 'crear_curso': {
      const title = texto(body.title, 160)
      const description = opcional(body.description, 2000)
      const publico = publicoDe(body.audienceRoles)
      if (!title || description === undefined) return error('Título obligatorio (máx. 160) y descripción de hasta 2000')
      if (publico === 'invalido') return error(ERR_PUBLICO)
      const posicion = await siguientePosicion('training_courses')
      if (posicion === null) return error('No se pudo guardar el cambio', 500)
      const { data, error: errBD } = await sb
        .from('training_courses')
        .insert({
          tenant_id: t.tenantId,
          title,
          description,
          audience_roles: publico,
          position: posicion,
          created_by: t.userId,
        })
        .select('id')
        .single()
      if (errBD) return fallaBD('crear_curso', errBD)
      return NextResponse.json({ ok: true, id: (data as { id: string }).id })
    }
    case 'editar_curso': {
      const title = texto(body.title, 160)
      const description = opcional(body.description, 2000)
      // Si el cuerpo no trae `audienceRoles` el público NO se toca: omitirlo no puede abrir el curso a todo el equipo.
      const publico = 'audienceRoles' in body ? publicoDe(body.audienceRoles) : undefined
      if (!esUuid(body.id) || !title || description === undefined) return error('Datos no válidos')
      if (publico === 'invalido') return error(ERR_PUBLICO)
      const { data, error: errBD } = await sb
        .from('training_courses')
        .update({
          title,
          description,
          ...(publico !== undefined ? { audience_roles: publico } : {}),
          updated_at: ahora,
        })
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('editar_curso', errBD)
      if (!data?.length) return error('Curso no encontrado', 404)
      return NextResponse.json({ ok: true })
    }
    case 'borrar_curso': {
      if (!esUuid(body.id)) return error('Datos no válidos')
      const { data, error: errBD } = await sb
        .from('training_courses')
        .delete()
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('borrar_curso', errBD)
      if (!data?.length) return error('Curso no encontrado', 404)
      return NextResponse.json({ ok: true })
    }
    case 'crear_leccion': {
      const title = texto(body.title, 160)
      const description = opcional(body.description, 4000)
      const video = videoDe(body.videoUrl)
      const panels = validarPantallas(body.panels)
      if (!esUuid(body.courseId) || !title || description === undefined) return error('Datos no válidos')
      if (video === 'invalido') return error(ERR_VIDEO)
      if (panels === 'invalido') return error(ERR_PANTALLAS)
      // El curso debe ser de ESTA subcuenta (la FK compuesta lo exige también en BD).
      const { data: curso, error: cursoErr } = await sb
        .from('training_courses')
        .select('id')
        .eq('tenant_id', t.tenantId)
        .eq('id', body.courseId)
        .maybeSingle()
      if (cursoErr) return fallaBD('crear_leccion_curso', cursoErr)
      if (!curso) return error('Curso no encontrado', 404)
      const posicionLeccion = await siguientePosicion('training_lessons', body.courseId)
      if (posicionLeccion === null) return error('No se pudo guardar el cambio', 500)
      const { data, error: errBD } = await sb
        .from('training_lessons')
        .insert({
          tenant_id: t.tenantId,
          course_id: body.courseId,
          title,
          description,
          video_url: video.url,
          video_provider: video.proveedor,
          panel_hrefs: panels,
          position: posicionLeccion,
        })
        .select('id')
        .single()
      if (errBD) return fallaBD('crear_leccion', errBD)
      return NextResponse.json({ ok: true, id: (data as { id: string }).id })
    }
    case 'editar_leccion': {
      const title = texto(body.title, 160)
      const description = opcional(body.description, 4000)
      const video = videoDe(body.videoUrl)
      // Si el cuerpo no trae `panels` la selección NO se toca: omitirlo no puede vaciar las pantallas de la lección.
      const panels = 'panels' in body ? validarPantallas(body.panels) : undefined
      if (!esUuid(body.id) || !title || description === undefined) return error('Datos no válidos')
      if (video === 'invalido') return error(ERR_VIDEO)
      if (panels === 'invalido') return error(ERR_PANTALLAS)
      const { data, error: errBD } = await sb
        .from('training_lessons')
        .update({
          title,
          description,
          video_url: video.url,
          video_provider: video.proveedor,
          ...(panels !== undefined ? { panel_hrefs: panels } : {}),
          updated_at: ahora,
        })
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('editar_leccion', errBD)
      if (!data?.length) return error('Lección no encontrada', 404)
      return NextResponse.json({ ok: true })
    }
    case 'borrar_leccion': {
      if (!esUuid(body.id)) return error('Datos no válidos')
      const { data, error: errBD } = await sb
        .from('training_lessons')
        .delete()
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('borrar_leccion', errBD)
      if (!data?.length) return error('Lección no encontrada', 404)
      return NextResponse.json({ ok: true })
    }
    case 'crear_sop': {
      const sop = validarSop(body.url, body.title)
      if (!esUuid(body.lessonId) || !sop.ok) return error(ERR_SOP)
      // La lección debe ser de ESTA subcuenta y no pasarse del máximo de SOPs.
      const { data: leccion, error: leccionErr } = await sb
        .from('training_lessons')
        .select('id')
        .eq('tenant_id', t.tenantId)
        .eq('id', body.lessonId)
        .maybeSingle()
      if (leccionErr) return fallaBD('crear_sop_leccion', leccionErr)
      if (!leccion) return error('Lección no encontrada', 404)
      const { count, error: countErr } = await sb
        .from('training_resources')
        .select('id', { count: 'exact', head: true })
        .eq('tenant_id', t.tenantId)
        .eq('lesson_id', body.lessonId)
      // Un count fallido leído como 0 saltaba el máximo por lección y duplicaba la posición.
      if (countErr) return fallaBD('crear_sop_count', countErr)
      if ((count ?? 0) >= MAX_SOPS_POR_LECCION) return error(`Máximo ${MAX_SOPS_POR_LECCION} SOPs por lección.`)
      const { data, error: errBD } = await sb
        .from('training_resources')
        .insert({
          tenant_id: t.tenantId,
          lesson_id: body.lessonId,
          title: sop.titulo,
          url: sop.url,
          position: count ?? 0,
        })
        .select('id')
        .single()
      if (errBD) return fallaBD('crear_sop', errBD)
      return NextResponse.json({ ok: true, id: (data as { id: string }).id })
    }
    case 'editar_sop': {
      const sop = validarSop(body.url, body.title)
      if (!esUuid(body.id) || !sop.ok) return error(ERR_SOP)
      const { data, error: errBD } = await sb
        .from('training_resources')
        .update({ title: sop.titulo, url: sop.url })
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('editar_sop', errBD)
      if (!data?.length) return error('SOP no encontrado', 404)
      return NextResponse.json({ ok: true })
    }
    case 'borrar_sop': {
      if (!esUuid(body.id)) return error('Datos no válidos')
      const { data, error: errBD } = await sb
        .from('training_resources')
        .delete()
        .eq('tenant_id', t.tenantId)
        .eq('id', body.id)
        .select('id')
      if (errBD) return fallaBD('borrar_sop', errBD)
      if (!data?.length) return error('SOP no encontrado', 404)
      return NextResponse.json({ ok: true })
    }
    case 'curso_estandar': {
      // Idempotente de verdad: la clave `seed_key` es única por subcuenta en BD, así que dos clics o dos pestañas
      // a la vez no duplican y renombrar el curso no provoca que se vuelva a sembrar.
      const posicionSeed = await siguientePosicion('training_courses')
      if (posicionSeed === null) return error('No se pudo guardar el cambio', 500)
      const { data: curso, error: errCurso } = await sb
        .from('training_courses')
        .insert({
          tenant_id: t.tenantId,
          title: CURSO_ESTANDAR.title,
          description: CURSO_ESTANDAR.description,
          seed_key: SEED_ESTANDAR,
          audience_roles: ['affiliate'],
          position: posicionSeed,
          created_by: t.userId,
        })
        .select('id')
        .single()
      if (errCurso?.code === '23505') return NextResponse.json({ ok: true, creado: false })
      if (errCurso || !curso) return fallaBD('curso_estandar', errCurso ?? { message: 'sin fila' })
      const cursoId = (curso as { id: string }).id
      const { error: errLecciones } = await sb.from('training_lessons').insert(
        CURSO_ESTANDAR.lecciones.map((l, i) => ({
          tenant_id: t.tenantId,
          course_id: cursoId,
          title: l.title,
          description: l.description,
          position: i,
        }))
      )
      if (errLecciones) {
        // Sin lecciones el curso quedaría vacío y, al existir ya su clave, no se podría volver a sembrar: se deshace.
        const { error: errDeshacer } = await sb
          .from('training_courses')
          .delete()
          .eq('tenant_id', t.tenantId)
          .eq('id', cursoId)
        if (errDeshacer)
          console.error('[formacion] curso_estandar: no se pudo deshacer el curso vacío:', errDeshacer.message)
        return fallaBD('curso_estandar/lecciones', errLecciones)
      }
      return NextResponse.json({ ok: true, creado: true, id: cursoId })
    }
    default:
      return error('Acción no válida')
  }
}
