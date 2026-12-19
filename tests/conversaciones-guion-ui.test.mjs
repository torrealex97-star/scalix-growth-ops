import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// Comprobaciones de código fuente del editor del guion (no hay navegador en CI). La verificación en pantalla real
// con sesión sigue siendo una prueba aparte.

const editor = readFileSync('app/[tenant]/conversaciones/GuionEditor.tsx', 'utf8')
const agente = readFileSync('app/[tenant]/conversaciones/AgenteTab.tsx', 'utf8')
const datos = readFileSync('components/conversaciones/agente/DatosPlantilla.tsx', 'utf8')
const hook = readFileSync('components/conversaciones/agente/useAgente.ts', 'utf8')

test('AgenteTab importa y monta GuionEditor con el tenant y el guion estructurado', () => {
  assert.match(agente, /import GuionEditor from '\.\/GuionEditor'/)
  assert.match(agente, /<GuionEditor[^>]*tenant=\{tenant\}[^>]*guion=\{edicion\.guion\}/)
})

test('La pantalla ofrece los tres campos de la plantilla y enseña la lista de pendientes del 409', () => {
  assert.match(agente, /<DatosPlantilla/)
  for (const campo of ['oferta', 'avatar', 'llamada']) assert.match(datos, new RegExp(`guion\\.${campo}`))
  // Al guardar y al cambiar de modo, el 409 de la puerta enseña QUÉ falta.
  assert.match(hook, /pendientes/)
  assert.match(hook, /mensajeError\(body, 'No se pudo guardar'\)/)
  assert.match(hook, /mensajeError\(body, 'No se pudo cambiar el modo'\)/)
})

test('GuionEditor usa la ruta del guion, cancela al desmontar y no deja peticiones colgadas', () => {
  assert.match(editor, /\/evergreen\/conversaciones\/agente\/guion/)
  assert.match(editor, /\$\{base\}\/restaurar/)
  assert.match(editor, /new AbortController\(\)/)
  assert.match(editor, /\.abort\(\)/)
  assert.match(editor, /signal/)
})

test('GuionEditor: accesible, contador con formatNumber y sin toLocaleString inline', () => {
  assert.match(editor, /aria-label="Guion del agente"/)
  assert.match(editor, /formatNumber/)
  assert.match(editor, /MAX_CARACTERES_GUION/)
  assert.doesNotMatch(editor, /toLocaleString/)
})

test('GuionEditor usa el núcleo puro: plantilla del propio tenant, avisos, tokens y marcadores', () => {
  assert.match(editor, /renderizarPlantilla\(datosDesdeGuion\(guion\)\)/)
  assert.match(editor, /avisosGuion\(/)
  assert.match(editor, /tokensAprox\(/)
  assert.match(editor, /marcadoresPendientes\(/)
})

test('GuionEditor pide confirmación antes de pisar texto o restaurar, y enlaza al simulador dentro de Agente', () => {
  assert.match(editor, /confirm\(/)
  assert.match(editor, /Cargar plantilla/)
  assert.match(editor, /Restaurar/)
  assert.match(editor, /tab=agente/)
})

test('GuionEditor no importa nada de servidor (no se cuela la BD en el bundle del cliente)', () => {
  assert.match(editor, /^'use client'/)
  assert.doesNotMatch(editor, /from '@supabase\/supabase-js'|guion-bd|requireTenant|SUPABASE_SERVICE_ROLE_KEY/)
})

test('GuionEditor: tras guardar no aborta su propia señal (si no, `ocupado` queda activo para siempre)', () => {
  assert.doesNotMatch(editor, /cargar\(nuevaSenal\(\)\)\s*\n?\s*\} catch/)
  const enviar = editor.slice(editor.indexOf('async function enviar'), editor.indexOf('function restaurar'))
  assert.doesNotMatch(enviar, /nuevaSenal\(\)\)/, 'la recarga posterior no debe llamar a nuevaSenal() dentro de enviar')
  assert.match(enviar, /setOcupado\(false\)/)
})
