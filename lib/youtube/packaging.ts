// Packaging de un reel propio cuando se espeja como Short de YouTube: título + descripción.
//
// Antes: título = primera línea del caption cortada a 90 caracteres y descripción = caption entero.
// Eso arrastraba emojis, hashtags y el CTA de ManyChat («comenta CLASE»), que en YouTube no dispara
// nada, y cortaba el título por donde YouTube lo trunca (40 en móvil, 60 en escritorio).
//
// Reglas portadas de youtube-agent-skill (Jake Schincariol, MIT): title.py (yt-package) y yt-seo.
//  - 60 caracteres es el corte de escritorio, 40 el del feed móvil; 100 el límite duro.
//  - Un número, un nombre o una fecha vale más que cualquier adjetivo. Máximo 2 palabras en mayúsculas.
//  - Las dos primeras líneas de la descripción son las únicas que se leen (snippet de búsqueda).
//  - Las etiquetas casi no cuentan: no se generan. Hashtags: como mucho 3 (YouTube muestra 3).
// Determinista y sin IA: corre en el cron, no cuesta nada y siempre da el mismo resultado.

import { puntuarHook } from '@/lib/content/hookscore'

const ESCRITORIO = 60
const MOVIL = 40
const DURO = 100

const VAGO = new Set(
  'increíble increible brutal locura enorme masivo masiva definitivo definitiva mejor potente secreto revolucionario alucinante épico epico perfecto perfecta completo completa todo bestial'.split(
    ' '
  )
)
const VACIAS = new Set(
  'el la los las un una unos unas de del al a en y o es son con tu tus mi mis este esta esto que cómo como qué por para se lo le'.split(
    ' '
  )
)
const COLGANTES = new Set([...VACIAS, 'sin', 'ni', 'pero', 'mi', 'su', 'sus', 'muy', 'más'])
const palabras = (t: string): string[] => t.toLowerCase().match(/[\p{L}\p{N}']+/gu) || []

export type AvisoTitulo = { tipo: string; mensaje: string }
export type LintTitulo = { titulo: string; caracteres: number; nota: number; fallos: AvisoTitulo[]; bien: string[] }

/** Port de title.py: la nota es 100 − 14 por fallo + 4 por acierto. */
export function lintTitulo(titulo: string, miniatura?: string): LintTitulo {
  const t = titulo.trim()
  const n = [...t].length
  const fallos: AvisoTitulo[] = []
  const bien: string[] = []
  if (n > DURO) fallos.push({ tipo: 'longitud', mensaje: `${n} caracteres: el límite de YouTube es ${DURO}` })
  else if (n > ESCRITORIO)
    fallos.push({ tipo: 'longitud', mensaje: `${n} caracteres: en escritorio se corta hacia el ${ESCRITORIO}` })
  else bien.push(`${n} caracteres, dentro del corte de escritorio (${ESCRITORIO})`)
  if (n > MOVIL) {
    const cabeza = [...t]
      .slice(0, MOVIL)
      .join('')
      .replace(/\s+\S*$/, '')
    fallos.push({ tipo: 'móvil', mensaje: `en el feed móvil se ve «${cabeza}…»: comprueba que el tema sobrevive` })
  }
  const mayus = t.split(/\s+/).filter((w) => [...w].length > 2 && w === w.toUpperCase() && /\p{L}/u.test(w))
  if (mayus.length > 2)
    fallos.push({ tipo: 'gritos', mensaje: `${mayus.length} palabras en mayúsculas: más de 2 se lee como spam` })
  else if (mayus.length) bien.push(`${mayus.length} palabra en mayúsculas para enfatizar`)
  const vagas = [...new Set(palabras(t).filter((w) => VAGO.has(w)))]
  if (vagas.length)
    fallos.push({ tipo: 'vago', mensaje: `${vagas.join(', ')}: cámbialo por un número, un nombre o una fecha` })
  const numeros = t.match(/\d[\d.,]*%?/g)
  if (numeros) bien.push(`lleva una cifra concreta (${numeros.slice(0, 3).join(', ')})`)
  else fallos.push({ tipo: 'sin-número', mensaje: 'sin número, fecha ni nombre: el arreglo más fiable' })
  if (/\?\s*$/.test(t)) bien.push('pregunta abierta en el título')
  if (
    !palabras(t)
      .slice(0, 3)
      .some((w) => !VACIAS.has(w))
  )
    fallos.push({ tipo: 'arranque', mensaje: 'las tres primeras palabras son relleno: adelanta el tema' })
  if (miniatura) {
    const comunes = [...new Set(palabras(t))].filter((w) => !VACIAS.has(w) && palabras(miniatura).includes(w))
    if (comunes.length)
      fallos.push({
        tipo: 'repetido',
        mensaje: `la miniatura repite «${comunes.join(', ')}»: debe decir lo que el título no dice`,
      })
    else bien.push('miniatura y título dicen cosas distintas')
    if (palabras(miniatura).length > 4)
      fallos.push({
        tipo: 'miniatura',
        mensaje: `${palabras(miniatura).length} palabras en la miniatura: tres es el techo`,
      })
  }
  return {
    titulo: t,
    caracteres: n,
    nota: Math.max(0, Math.min(100, 100 - 14 * fallos.length + 4 * bien.length)),
    fallos,
    bien,
  }
}

// ── Caption de Instagram → texto apto para YouTube ───────────────────────────

const EMOJI = /[\p{Extended_Pictographic}\u{FE0F}\u{200D}\u{1F3FB}-\u{1F3FF}]/gu
// El verbo admite mayúscula inicial; la palabra clave tiene que ir en MAYÚSCULAS (así se distingue de «comenta esto»).
const CTA_IG =
  /([Cc]omenta|[Cc]omentad|[Ee]scribe|[Ee]scríbeme|[Pp]on)\s+([Ll]a palabra\s+)?["«“']?([A-ZÁÉÍÓÚÑ0-9]{3,})["»”']?/u
const LINEA_SOLO_IG =
  /(link|enlace) en (la |mi )?bio|sígueme|sigueme|dale (a )?like|guárdalo|guardalo|comparte (este|con)/i

/** Palabra clave del CTA de ManyChat («comenta CLASE»), si la hay. */
export function ctaInstagram(caption: string): string | null {
  return caption.match(CTA_IG)?.[3] ?? null
}

export function hashtagsDe(caption: string, max = 3): string[] {
  const vistos = new Set<string>()
  for (const h of caption.match(/#[\p{L}\p{N}_]+/gu) || []) {
    const k = h.toLowerCase()
    if (k === '#shorts' || vistos.has(k)) continue
    vistos.add(k)
    if (vistos.size >= max) break
  }
  return [...vistos]
}

/** Líneas del caption sin emojis, hashtags, menciones, enlaces ni CTAs que solo funcionan en Instagram. */
export function limpiarCaption(caption: string): string[] {
  return (caption || '')
    .split(/\n+/)
    .map((l) =>
      l
        .replace(EMOJI, '')
        .replace(/#[\p{L}\p{N}_]+/gu, '')
        .replace(/@[\w.]+/g, '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
    )
    .filter((l) => l && !CTA_IG.test(l) && !LINEA_SOLO_IG.test(l) && /\p{L}/u.test(l))
}

/** Ajusta a ≤60 caracteres cortando por palabra (o por signo de puntuación si cae antes). */
export function ajustarTitulo(t: string, max = ESCRITORIO): string {
  const limpio = t
    .replace(/\s+/g, ' ')
    .replace(/^[\s\-–—:.,¡!]+/, '')
    .trim()
  const sinCierre = limpio.replace(/[.,;:…]+$/, '')
  if ([...sinCierre].length <= max) return sinCierre
  const corte = [...sinCierre].slice(0, max + 1).join('')
  const porSigno = corte.match(/^(.{25,}?)[.:;!?—–](\s|$)/u)
  const base = porSigno ? porSigno[1] + (corte[porSigno[1].length] === '?' ? '?' : '') : corte.replace(/\s+\S*$/, '')
  // Nunca terminar en una palabra de enlace («…en 30 días sin»): se lee como un corte, no como un título.
  const palabrasBase = base
    .replace(/[\s,;:\-–—]+$/, '')
    .trim()
    .split(' ')
  while (palabrasBase.length > 3 && COLGANTES.has(palabrasBase[palabrasBase.length - 1].toLowerCase()))
    palabrasBase.pop()
  return palabrasBase.join(' ')
}

const primeraFrase = (t: string) => t.match(/^.+?[.?!](\s|$)/u)?.[0].trim() ?? t

export type CandidatoTitulo = { origen: 'hook' | 'caption' | 'frase' | 'tema'; lint: LintTitulo }
export type PaqueteShort = { titulo: string; descripcion: string; candidatos: CandidatoTitulo[]; ctaIg: string | null }

/**
 * Elige el título entre varias candidatas (hook hablado, primera línea del caption, su primera frase,
 * tema del análisis) por la nota del linter — la regla de yt-package «escribe varias, quédate la
 * mejor» — y monta la descripción con el snippet arriba y el CTA de Instagram traducido.
 */
export function paqueteShort(input: {
  caption: string | null
  permalink: string | null
  analysis?: { hook?: string; tema?: string } | null
}): PaqueteShort {
  const caption = input.caption || ''
  const lineas = limpiarCaption(caption)
  const brutos: [CandidatoTitulo['origen'], string | undefined][] = [
    ['hook', input.analysis?.hook],
    ['caption', lineas[0]],
    ['frase', lineas[0] ? primeraFrase(lineas.join(' ')) : undefined],
    ['tema', input.analysis?.tema],
  ]
  const vistos = new Set<string>()
  const candidatos: CandidatoTitulo[] = []
  for (const [origen, raw] of brutos) {
    const t = raw ? ajustarTitulo(raw.replace(/^["«“]|["»”]$/g, '').replace(EMOJI, '')) : ''
    if ([...t].length < 8 || vistos.has(t.toLowerCase())) continue
    vistos.add(t.toLowerCase())
    candidatos.push({ origen, lint: lintTitulo(t) })
  }
  // El tema de la IA DESCRIBE el vídeo, no engancha («Responder leads con IA»): por ser corto sacaría
  // buena nota, así que solo compite si no hay hook ni caption utilizables.
  const titulables = candidatos.filter((c) => c.origen !== 'tema')
  // Empate en el linter (mide FORMA: longitud, cifra, mayúsculas): desempata la nota del hook, que mide
  // si engancha — «Hola chicos, hoy un vídeo increíble» y un buen caption pueden sacar el mismo 76.
  const enganche = (c: CandidatoTitulo) => puntuarHook(c.lint.titulo)?.veredicto ?? 0
  const ganador = [...(titulables.length ? titulables : candidatos)].sort(
    (a, b) => b.lint.nota - a.lint.nota || enganche(b) - enganche(a)
  )[0]
  const titulo = ganador?.lint.titulo || 'Nuevo Short'

  const ctaIg = ctaInstagram(caption)
  const snippet = lineas.slice(0, 2).join('\n') || input.analysis?.tema || titulo
  const resto = lineas.slice(2).join('\n')
  const enlace = input.permalink
    ? ctaIg
      ? `👉 El recurso está en Instagram: comenta "${ctaIg}" en el reel original → ${input.permalink}`
      : `Vídeo original en Instagram → ${input.permalink}`
    : ctaIg
      ? `👉 El recurso está en Instagram: comenta "${ctaIg}" en el reel original.`
      : ''
  const hashtags = [...hashtagsDe(caption, 2), '#shorts'].join(' ')
  const descripcion = [snippet, enlace, resto, hashtags].filter(Boolean).join('\n\n').slice(0, 4900)
  return { titulo, descripcion, candidatos, ctaIg }
}
