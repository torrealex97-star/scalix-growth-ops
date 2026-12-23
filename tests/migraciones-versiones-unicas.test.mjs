import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

// ── CONSISTENCIA DEL SET DE MIGRACIONES ───────────────────────────────────────────────────────
//
// Dos ficheros con la MISMA versión no se pueden registrar por separado en
// `supabase_migrations.schema_migrations`: la segunda queda sombreada y nunca corre (así nació
// `DB-02`). Este test cierra la puerta a que vuelva a pasar y vigila que los renombrados del
// 28-nov conserven su SQL y no dejen referencias al nombre viejo.

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const dir = join(root, 'supabase/migrations')
const ficheros = readdirSync(dir).filter((f) => f.endsWith('.sql'))
const version = (f) => f.slice(0, f.indexOf('_'))
const leer = (f) => readFileSync(join(dir, f), 'utf8')

test('cada versión de migración es única en el directorio', () => {
  const porVersion = new Map()
  for (const f of ficheros) {
    const v = version(f)
    if (!porVersion.has(v)) porVersion.set(v, [])
    porVersion.get(v).push(f)
  }
  const duplicadas = [...porVersion.entries()].filter(([, fs]) => fs.length > 1)
  assert.deepEqual(
    duplicadas.map(([v, fs]) => `${v}: ${fs.join(' + ')}`),
    [],
    'dos ficheros con la misma versión no se pueden registrar por separado'
  )
})

test('el nombre de fichero empieza por una versión numérica de 14 dígitos', () => {
  const malos = ficheros.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f))
  assert.deepEqual(malos, [])
})

// Las dos migraciones renombradas el 28-nov: la versión nueva es la única del directorio y el SQL
// viaja entero (un renombrado no debe perder el `ALTER` ni el backfill).
test('las migraciones renombradas conservan su SQL bajo la versión nueva', () => {
  const renombradas = {
    '20260921110000_f6_fathom_match_review_contact_id.sql': [
      /ALTER TABLE public\.fathom_match_review/,
      /ADD COLUMN IF NOT EXISTS contact_id UUID REFERENCES public\.contacts/,
      /UPDATE public\.fathom_match_review/,
    ],
    '20260919231000_knowledge_embeddings.sql': [/match_knowledge_chunks/, /hnsw/i],
  }
  for (const [f, patrones] of Object.entries(renombradas)) {
    assert.ok(ficheros.includes(f), `falta ${f} (¿se revirtió el renombrado?)`)
    const sql = leer(f)
    for (const p of patrones) assert.match(sql, p, `${f} perdió parte de su SQL`)
  }
})

test('nadie referencia el nombre viejo de una migración renombrada', () => {
  const viejos = ['20260921100000_f6_fathom_match_review_contact_id.sql', '20260919230000_knowledge_embeddings.sql']
  // Se recorre TODO el árbol, no una lista de carpetas: una referencia en `components/`, `jobs/` o en
  // un `.md` de la raíz cuenta igual. Se excluyen dependencias, artefactos de build y los adjuntos
  // importados (`.cloud-attachments/`, ignorado por git), que citan nombres históricos a propósito.
  const excluir = new Set([
    'node_modules',
    '.git',
    '.next',
    '.cloud-attachments',
    'test-results',
    'verificacion-visual-778',
    '.worktrees',
  ])
  const esteFichero = 'tests/migraciones-versiones-unicas.test.mjs'
  const encontrados = []
  const recorrer = (rel) => {
    for (const e of readdirSync(join(root, rel), { withFileTypes: true })) {
      if (excluir.has(e.name)) continue
      const r = rel ? join(rel, e.name) : e.name
      if (r === esteFichero) continue // el comprobador cita los nombres viejos a propósito
      if (e.isDirectory()) recorrer(r)
      else if (/\.(ts|tsx|mjs|cjs|js|md|sql|json|ya?ml)$/.test(e.name)) {
        const txt = readFileSync(join(root, r), 'utf8')
        for (const v of viejos) if (txt.includes(v)) encontrados.push(`${r} → ${v}`)
      }
    }
  }
  recorrer('')
  assert.deepEqual(encontrados, [], 'quedan referencias al nombre viejo')
})
