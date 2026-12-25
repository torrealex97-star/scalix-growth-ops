import postgres from 'postgres'

/**
 * Ejecutor SQL read-only del servidor MCP.
 *
 * Seguridad por capas (defensa en profundidad — ninguna capa confía en la anterior):
 *  1. CONEXIÓN: role mcp_reader — sin login, sin INSERT/UPDATE/DELETE, sin acceso a las tablas
 *     OAuth ni a las funciones de auth de Supabase. GRANT SELECT explícito por tabla.
 *  2. SESIÓN: SET LOCAL request.jwt.claims = sub real del usuario que autorizó la conexión.
 *     auth.uid() lo lee y TODAS las policies RLS (auth_tenant_ids, is_super_admin) heredan
 *     exactamente el mismo aislamiento por subcuenta que la sesión web del usuario.
 *  3. TRANSACCIÓN: READ ONLY — cualquier escritura (incluso un INSERT en una CTE o función)
 *     revienta la transacción entera.
 *  4. LÍMITES: statement_timeout (timeout), máximo de filas devueltas y tamaño máximo de consulta.
 *
 * El pool es UNO por proceso (como lib/vsl/db.ts): cada consulta crea su propia transacción
 * con sus SET LOCAL, que mueren al terminar — no hay estado de sesión que fugar entre peticiones.
 */
const READ_ONLY_CLAIMS_HINT =
  'Consulta rechazada: solo se permiten sentencias SELECT o WITH. El servidor MCP es de solo lectura.'

export type SqlResult =
  | { ok: true; rows: Record<string, unknown>[]; rowCount: number; truncated: boolean; durationMs: number }
  | { ok: false; error: string }

const MAX_QUERY_LENGTH = 20_000
const MAX_ROWS = 500
const STATEMENT_TIMEOUT_MS = 8_000
const IDLE_TIMEOUT_S = 20

let client: ReturnType<typeof postgres> | null = null

function getClient(): ReturnType<typeof postgres> {
  if (client) return client
  const url = process.env.POSTGRES_URL
  if (!url || url === '[SENSITIVE]') throw new Error('POSTGRES_URL no está disponible en runtime')
  client = postgres(url, {
    ssl: 'require',
    max: 1,
    prepare: false,
    idle_timeout: IDLE_TIMEOUT_S,
    max_lifetime: 60 * 30,
    max_pipeline: 1, // Supavisor puede no contestar a consultas encadenadas (ver lib/vsl/db.ts)
  })
  return client
}

/**
 * ¿La consulta es de solo lectura? Análisis sintáctico ligero (sin parser completo):
 * se eliminan literales de cadena, comentarios, y se exige que la sentencia comience por
 * SELECT/WITH y no contenga palabra clave de escritura ni de cambio de sesión.
 * La garantía REAL es la transacción READ ONLY; esto es la primera barrera y el mensaje
 * de error accionable.
 */
/**
 * Quita comentarios y literales del SQL con un ANALIZADOR LÉXICO real (no con regex en cadena).
 *
 * El orden importaba: la versión anterior quitaba primero los literales y luego los comentarios, así que una comilla
 * dentro de un comentario de bloque desincronizaba el quitador de literales y se tragaba `; reset role; …`, dejando la
 * lista de palabras prohibidas viendo solo `select 1`. Aquí se recorre el texto UNA vez, respetando comentarios de
 * línea y de bloque (anidados), cadenas simples (con comilla doblada y, tras E, con barra invertida), dollar-quoting e
 * identificadores entre comillas dobles. Devuelve `null` si algo queda sin cerrar: ante la duda, se rechaza.
 */
export function sinLiteralesNiComentarios(sqlText: string): string | null {
  const t = sqlText
  let out = ''
  let i = 0
  while (i < t.length) {
    const c = t[i]
    const sig = t[i + 1]
    if (c === '-' && sig === '-') {
      const fin = t.indexOf('\n', i)
      i = fin === -1 ? t.length : fin
      out += ' '
      continue
    }
    if (c === '/' && sig === '*') {
      let prof = 1
      i += 2
      while (i < t.length && prof > 0) {
        if (t[i] === '/' && t[i + 1] === '*') {
          prof++
          i += 2
        } else if (t[i] === '*' && t[i + 1] === '/') {
          prof--
          i += 2
        } else i++
      }
      if (prof > 0) return null
      out += ' '
      continue
    }
    if (c === "'") {
      const escapes = i > 0 && (t[i - 1] === 'E' || t[i - 1] === 'e') && !/[A-Za-z0-9_]/.test(t[i - 2] ?? ' ')
      i++
      let cerrada = false
      while (i < t.length) {
        if (escapes && t[i] === '\\') {
          i += 2
          continue
        }
        if (t[i] === "'") {
          if (t[i + 1] === "'") {
            i += 2
            continue
          }
          i++
          cerrada = true
          break
        }
        i++
      }
      if (!cerrada) return null
      out += "''"
      continue
    }
    if (c === '"') {
      i++
      let cerrada = false
      while (i < t.length) {
        if (t[i] === '"') {
          if (t[i + 1] === '"') {
            i += 2
            continue
          }
          i++
          cerrada = true
          break
        }
        i++
      }
      if (!cerrada) return null
      out += '"x"'
      continue
    }
    if (c === '$') {
      const m = /^\$([A-Za-z_][A-Za-z0-9_]*)?\$/.exec(t.slice(i, i + 80))
      if (m) {
        const cierre = t.indexOf(m[0], i + m[0].length)
        if (cierre === -1) return null
        i = cierre + m[0].length
        out += "''"
        continue
      }
    }
    out += c
    i++
  }
  return out
}

/**
 * ¿La consulta es de solo lectura? Primera barrera y mensaje accionable; la garantía REAL son las capas de debajo:
 * protocolo EXTENDIDO (una sola sentencia por construcción), rol `mcp_reader` y transacción READ ONLY.
 */
export function esConsultaSoloLectura(sqlText: string): boolean {
  const limpio = sinLiteralesNiComentarios(sqlText)
  if (limpio === null) return false
  const sinEspacios = limpio.replace(/\s+/g, ' ').trim()
  if (!/^(select|with|explain|table)\b/i.test(sinEspacios)) return false
  if (/;.*\S/.test(sinEspacios.replace(/;$/, ''))) return false // una sola sentencia
  if (
    /\b(insert|update|delete|merge|create|alter|drop|truncate|grant|revoke|copy|vacuum|analyze|call|do|set|reset|role|session|authorization|listen|notify|lock|reindex|cluster|comment|security\s+label|set_config|into|pg_sleep|dblink|lo_import|lo_export|pg_read_file|pg_read_binary_file|pg_ls_dir)\b/i.test(
      sinEspacios
    )
  ) {
    return false
  }
  return true
}

type FilaMcp = Record<string, unknown>

export async function ejecutarSqlMcp(
  sqlText: string,
  opts: { userId: string; email: string; clientId: string }
): Promise<SqlResult> {
  const consulta = sqlText.trim()
  if (!consulta) return { ok: false, error: 'Consulta vacía' }
  if (consulta.length > MAX_QUERY_LENGTH) {
    return { ok: false, error: `Consulta demasiado larga (máximo ${MAX_QUERY_LENGTH} caracteres)` }
  }
  if (!esConsultaSoloLectura(consulta)) return { ok: false, error: READ_ONLY_CLAIMS_HINT }

  const started = Date.now()
  try {
    const sql = getClient()
    const claims = JSON.stringify({ sub: opts.userId, email: opts.email, role: 'authenticated' })
    type TransactionSqlTipado = postgres.TransactionSql<FilaMcp>
    const rows = (await sql.begin(async (tx: TransactionSqlTipado) => {
      await tx.unsafe(`select set_config('request.jwt.claims', $1, true)`, [claims])
      await tx.unsafe(`set local statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
      // CRÍTICO: POSTGRES_URL conecta como propietario de las tablas y el propietario SE SALTA
      // RLS por defecto. Bajar al rol lector DENTRO de la transacción hace efectivo el RLS y
      // restringe los privilegios a los GRANT SELECT de la migración.
      await tx.unsafe(`set local role mcp_reader`)
      // DEFERRABLE: si la transacción tarda en poder declararse read-only, espera en vez de fallar.
      await tx.unsafe(`set local transaction_read_only = on`)
      // `simple: false` fuerza el protocolo EXTENDIDO: con él, varias sentencias en una consulta son un error de
      // Postgres. Con args vacíos postgres.js usa por defecto el protocolo simple, que SÍ ejecuta varias.
      return tx.unsafe(consulta, [], { simple: false } as unknown as { prepare: boolean }) as unknown as FilaMcp[]
    })) as unknown as FilaMcp[]
    const truncated = rows.length > MAX_ROWS
    return {
      ok: true,
      rows: truncated ? rows.slice(0, MAX_ROWS) : rows,
      rowCount: rows.length,
      truncated,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    // No se filtra el SQL real ni valores: solo el mensaje de Postgres.
    return { ok: false, error: message.slice(0, 500) }
  }
}

// ---------------------------------------------------------------------------------------------------------------
// ESCRITURA (solo super administrador + scope `write` + confirmación explícita).
// Capas: rol `mcp_writer` (sin login ni BYPASSRLS; DML solo en tablas de negocio, nunca OAuth/auth), RLS con las claims
// del usuario, `is_super_admin()` comprobado en BD dentro de la transacción, una sentencia, UPDATE/DELETE con WHERE,
// tope de filas (rollback si se supera) y auditoría en `mcp_audit_log` tanto si sale bien como si no.
// ---------------------------------------------------------------------------------------------------------------
export const MAX_WRITE_ROWS = 100
const PROHIBIDAS_ESCRITURA =
  /\b(create|alter|drop|truncate|grant|revoke|copy|vacuum|analyze|call|do|reset|role|session|authorization|listen|notify|lock|reindex|cluster|comment|set_config|pg_sleep|dblink|lo_import|lo_export|pg_read_file|pg_read_binary_file|pg_ls_dir|mcp_oauth_\w+|auth\.\w+|sales|sales_tramos\w*|collections|payment_plans|payment_follow_ups|refunds|reservation_refund_requests|commissions|commission_invoices|commission_rules|expenses|stripe_\w+|sale_expected_installments|email_invoices|sequra_delinquent_customers)\b/i

/** Texto sin lo que va entre paréntesis: un WHERE dentro de una subconsulta no cuenta como WHERE de la sentencia. */
function sinParentesis(t: string): string {
  let d = 0
  let out = ''
  for (const c of t) {
    if (c === '(') d++
    else if (c === ')') d = Math.max(0, d - 1)
    else out += d === 0 ? c : ' '
  }
  return out
}

/** Una sola sentencia INSERT/UPDATE/DELETE; UPDATE y DELETE exigen WHERE (nada de tocar la tabla entera por descuido). */
export function esEscrituraPermitida(
  sqlText: string
): { ok: true; tipo: 'insert' | 'update' | 'delete' } | { ok: false; error: string } {
  const limpio = sinLiteralesNiComentarios(sqlText)
  if (limpio === null) return { ok: false, error: 'SQL con comentario, cadena o identificador sin cerrar' }
  const t = limpio.replace(/\s+/g, ' ').trim().replace(/;$/, '')
  const m = /^(insert|update|delete)\b/i.exec(t)
  if (!m) return { ok: false, error: 'Solo se admite una sentencia INSERT, UPDATE o DELETE' }
  if (/;/.test(t)) return { ok: false, error: 'Solo una sentencia por llamada' }
  if (/"x"/.test(t)) return { ok: false, error: 'No se admiten identificadores entre comillas dobles en escritura' }
  if (PROHIBIDAS_ESCRITURA.test(t))
    return {
      ok: false,
      error:
        'La sentencia contiene una palabra no permitida (DDL, cambio de rol, tablas OAuth/auth o tablas de dinero: docs/MONEY.md)',
    }
  const tipo = m[1].toLowerCase() as 'insert' | 'update' | 'delete'
  if (tipo !== 'insert' && !/\bwhere\b/i.test(sinParentesis(t)))
    return { ok: false, error: `${tipo.toUpperCase()} sin WHERE: añade una condición` }
  return { ok: true, tipo }
}

export type EscrituraResult =
  { ok: true; rows: Record<string, unknown>[]; affected: number; durationMs: number } | { ok: false; error: string }

class EscrituraRechazada extends Error {}

export async function ejecutarEscrituraMcp(
  sqlText: string,
  opts: { userId: string; email: string; clientId: string }
): Promise<EscrituraResult> {
  const consulta = sqlText.trim()
  if (!consulta) return { ok: false, error: 'Sentencia vacía' }
  if (consulta.length > MAX_QUERY_LENGTH)
    return { ok: false, error: `Sentencia demasiado larga (máximo ${MAX_QUERY_LENGTH} caracteres)` }
  const v = esEscrituraPermitida(consulta)
  if (!v.ok) return { ok: false, error: v.error }

  const started = Date.now()
  const sql = getClient()
  let resultado: EscrituraResult
  try {
    const claims = JSON.stringify({ sub: opts.userId, email: opts.email, role: 'authenticated' })
    type Tx = postgres.TransactionSql<FilaMcp>
    const res = (await sql.begin(async (tx: Tx) => {
      await tx.unsafe(`select set_config('request.jwt.claims', $1, true)`, [claims])
      await tx.unsafe(`set local statement_timeout = ${STATEMENT_TIMEOUT_MS}`)
      await tx.unsafe(`set local role mcp_writer`)
      const admin = (await tx.unsafe(`select public.is_super_admin() as ok`, [], {
        simple: false,
      } as never)) as unknown as FilaMcp[]
      if (admin[0]?.ok !== true) throw new EscrituraRechazada('Solo el super administrador puede escribir con el MCP')
      const r = (await tx.unsafe(consulta, [], { simple: false } as unknown as {
        prepare: boolean
      })) as unknown as FilaMcp[] & { count?: number }
      const afectadas = typeof r.count === 'number' ? r.count : r.length
      if (afectadas > MAX_WRITE_ROWS)
        throw new EscrituraRechazada(
          `Afectaría a ${afectadas} filas (máximo ${MAX_WRITE_ROWS}): afina el WHERE. No se ha cambiado nada.`
        )
      return { rows: Array.from(r), afectadas }
    })) as unknown as { rows: FilaMcp[]; afectadas: number }
    resultado = {
      ok: true,
      rows: res.rows.slice(0, MAX_ROWS),
      affected: res.afectadas,
      durationMs: Date.now() - started,
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    resultado = { ok: false, error: message.slice(0, 500) }
  }
  // Auditoría fuera de la transacción de escritura: queda constancia aunque se haya revertido.
  try {
    await sql.unsafe(
      `insert into public.mcp_audit_log (user_id, email, client_id, tool, statement, affected_rows, ok, error) values ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [
        opts.userId,
        opts.email,
        opts.clientId,
        'write_db',
        consulta.slice(0, 4000),
        resultado.ok ? resultado.affected : 0,
        resultado.ok,
        resultado.ok ? null : resultado.error,
      ] as never
    )
  } catch {
    /* la auditoría nunca debe tumbar la respuesta; el fallo queda en los logs de Postgres */
  }
  return resultado
}
