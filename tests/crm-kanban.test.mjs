import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const page = readFileSync('app/[tenant]/crm/seguimiento/page.tsx', 'utf8')
const route = readFileSync('app/api/[tenant]/evergreen/appointments/followup-stage/route.ts', 'utf8')

test('el Kanban permite mover oportunidades con drag and drop y con un control accesible', () => {
  assert.match(page, /draggable=\{canChangeStatus && savingStageId !== a\.id\}/)
  assert.match(page, /onDrop=\{\(event\) =>/)
  assert.match(page, /handleKanbanDrop\(stage\)/)
  assert.match(page, /aria-label=\{`Mover \$\{a\.contacts\?\.full_name \|\| 'contacto'\} a otra etapa`\}/)
  assert.match(page, /<Select[\s\S]*?handleFollowupStageChange\(/)
})

test('el movimiento reutiliza la persistencia optimista y revierte ante un fallo', () => {
  assert.match(page, /fetch\(`\/api\/\$\{tenant\}\/evergreen\/appointments\/followup-stage`/)
  assert.match(page, /followup_stage: prevStage, notes: prevNotes/)
  assert.match(page, /previousStage: prevStage/)
  assert.match(page, /toast\.error\('Error al actualizar la etapa'/)
})

test('el Kanban no monta las 551 tarjetas a la vez y deja columnas legibles con scroll horizontal', () => {
  assert.match(page, /const KANBAN_PAGE_SIZE = 20/)
  assert.match(page, /stageAppts\.slice\(0, visibles\)\.map/)
  assert.match(page, /Mostrar \{Math\.min\(KANBAN_PAGE_SIZE, restantes\)\} más/)
  assert.match(page, /overflow-x-auto pb-2" style=\{\{ scrollSnapType: 'x mandatory' \}\}/)
  assert.match(page, /w-72 shrink-0 rounded-lg/)
  assert.match(page, /style=\{\{ scrollSnapAlign: 'start' \}\}/)
  assert.match(page, /flex flex-wrap items-start justify-between gap-3/)
})

test('la vista Tabla no monta las 551 filas a la vez y crece de 20 en 20', () => {
  assert.match(page, /const TABLE_PAGE_SIZE = 20/)
  assert.match(page, /const \[visiblesTabla, setVisiblesTabla\] = useState\(TABLE_PAGE_SIZE\)/)
  assert.match(page, /filtered\.slice\(0, visiblesTabla\)\.map\(\(a\) =>/)
  assert.match(page, /const restantesTabla = Math\.max\(0, filtered\.length - visiblesTabla\)/)
  assert.match(page, /onClick=\{mostrarMasTabla\}/)
  assert.match(page, /Mostrar \{Math\.min\(TABLE_PAGE_SIZE, restantesTabla\)\} más/)
})

test('el endpoint impide mover una agenda de otra subcuenta o fuera del alcance del usuario', () => {
  assert.match(route, /\.eq\('tenant_id', t\.tenantId\)/)
  assert.match(route, /appt\.setter_id !== t\.userId && appt\.closer_id !== t\.userId/)
  assert.match(route, /Solo puedes gestionar tus propias agendas/)
  assert.match(route, /updateQuery\.is\('followup_stage', null\)/)
  assert.match(route, /status: 409/)
  assert.match(route, /action: 'followup_stage_update'/)
})
