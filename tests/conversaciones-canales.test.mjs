import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { canalLegible } from '../lib/conversaciones/canales.ts'

test('etiqueta de canal: conocidos en su forma visible, desconocidos capitalizados y vacío es «Chat»', () => {
  assert.equal(canalLegible('instagram'), 'Instagram')
  assert.equal(canalLegible('tiktok'), 'TikTok')
  assert.equal(canalLegible('whatsapp'), 'WhatsApp')
  assert.equal(canalLegible('sms'), 'SMS')
  assert.equal(canalLegible('linkedin'), 'Linkedin')
  assert.equal(canalLegible(null), 'Chat')
  assert.equal(canalLegible('  '), 'Chat')
})

test('la bandeja abre en «Todas», filtra por plataforma en la consulta y avisa cuando un filtro deja la lista vacía', () => {
  const p = readFileSync('app/[tenant]/conversaciones/BandejaTab.tsx', 'utf8')
  assert.match(p, /useParamUrl<string>\('estado', TODOS\)/, 'el estado por defecto es «todas», no «abierta»')
  assert.match(p, /useParamUrl<Plataforma>\('canal', 'todos', PLATAFORMAS\)/)
  assert.match(p, /q = q\.eq\('channel', plataforma\)/, 'Instagram y TikTok se filtran en la consulta')
  assert.match(p, /q\.neq\('channel', 'instagram'\)\.neq\('channel', 'tiktok'\)/, 'Otros canales excluye IG y TikTok')
  assert.match(p, /Sin conversaciones con estos filtros/, 'lista vacía por filtro no se confunde con «no hay datos»')
  assert.match(p, /canalLegible\(c\.channel\)/)
})
