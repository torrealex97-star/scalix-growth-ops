// NÚCLEO PURO DEL GUION DEL AGENTE (sin BD ni red). El guion es el texto largo que cada subcuenta escribe o pega en
// «Agente de IA»: gobierna la voz y las etapas, pero NUNCA las reglas duras (van después en `construirPrompt`) ni el
// validador de salida. Aquí solo se valida, se normaliza y se avisa; nada se trunca en silencio.

import { formatNumber } from '@/lib/utils'
import { detectarBloqueos } from './redactor'

export const MAX_CARACTERES_GUION = 20_000
export const MAX_VERSIONES_GUION = 10

export type ResultadoGuion = { ok: true; texto: string } | { ok: false; error: string }

// Caracteres de control salvo tabulador (\t) y salto de línea (\n).
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g
const PENDIENTE = /\[COMPLETAR:\s*([^\]]*?)\s*\]/g
const CREDENCIAL = /\b(api[_-]?key|secret|token|password|contrase(?:ñ|n)a|clave)\b\s*[:=]\s*\S+/i

/** Valida lo que llega del editor: texto no vacío, normalizado y dentro del máximo. Nunca recorta en silencio. */
export function validarGuion(entrada: unknown): ResultadoGuion {
  if (typeof entrada !== 'string') return { ok: false, error: 'El guion debe ser texto.' }
  const texto = entrada.replace(/\r\n?/g, '\n').replace(CONTROL, '').trim()
  if (!texto) return { ok: false, error: 'El guion está vacío.' }
  if (texto.length > MAX_CARACTERES_GUION)
    return {
      ok: false,
      error: `El guion supera el máximo de ${formatNumber(MAX_CARACTERES_GUION)} caracteres (tiene ${formatNumber(texto.length)}).`,
    }
  return { ok: true, texto }
}

/** Descripción de cada `[COMPLETAR: …]` que aún no se ha rellenado. Mientras haya alguno, el agente no se activa. */
export function marcadoresPendientes(texto: string): string[] {
  return [...texto.matchAll(PENDIENTE)].map((m) => m[1])
}

/** Avisos para quien edita (no bloquean el guardado): lo que el agente no podrá enviar o lo que no debería ir en un guion. */
export function avisosGuion(texto: string): string[] {
  const b = detectarBloqueos(texto)
  const avisos: string[] = []
  if (b.enlace)
    avisos.push('El guion incluye enlaces: el agente solo puede enviar el enlace de agenda, los demás se bloquearán.')
  if (b.precio)
    avisos.push(
      'El guion menciona precios, descuentos o condiciones: el agente no puede darlos y traspasará a una persona.'
    )
  if (CREDENCIAL.test(texto))
    avisos.push('Parece haber una clave o contraseña en el guion: quítala, el texto llega al modelo de IA.')
  return avisos
}

/** Aproximación barata de tokens (caracteres / 4) para mostrar el coste del guion. */
export function tokensAprox(texto: string): number {
  return Math.ceil(texto.length / 4)
}
