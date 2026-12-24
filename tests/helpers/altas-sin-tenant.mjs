import ts from 'typescript'

// Busca altas (`insert`/`upsert`) a tablas con `tenant_id` obligatorio cuyo objeto no lo lleva.
// Lee el árbol del código, no el texto: ve el objeto aunque esté en una variable, en un `...payload`
// o dentro de un `.map()`. Lo que no sabe resolver lo da por sin subcuenta: callar sería fingir que pasa.

const sinEnvolver = (n) => {
  while (
    n &&
    (ts.isParenthesizedExpression(n) ||
      ts.isAsExpression(n) ||
      ts.isSatisfiesExpression(n) ||
      ts.isNonNullExpression(n))
  )
    n = n.expression
  return n
}

/** Declaración de `nombre` visible desde `desde`: sube por los ámbitos, el más cercano primero. */
function declaracion(nombre, desde) {
  for (let ambito = desde.parent; ambito; ambito = ambito.parent) {
    if (ts.isFunctionLike(ambito) && ambito.parameters.some((p) => p.name.getText() === nombre)) return null
    for (const s of ambito.statements ?? []) {
      if (!ts.isVariableStatement(s)) continue
      for (const d of s.declarationList.declarations) if (d.name.getText() === nombre) return d
    }
  }
  return null
}

function devuelve(fn, vistos) {
  if (!ts.isBlock(fn.body)) return llevaTenant(fn.body, vistos)
  const salidas = []
  const visitar = (n) => {
    if (ts.isFunctionLike(n)) return
    if (ts.isReturnStatement(n) && n.expression) salidas.push(n.expression)
    ts.forEachChild(n, visitar)
  }
  ts.forEachChild(fn.body, visitar)
  return salidas.length > 0 && salidas.every((s) => llevaTenant(s, vistos))
}

function llevaTenant(nodo, vistos = new Set()) {
  const n = sinEnvolver(nodo)
  if (!n || vistos.has(n)) return false
  const v = new Set(vistos).add(n)
  if (ts.isObjectLiteralExpression(n))
    return n.properties.some((p) =>
      ts.isSpreadAssignment(p) ? llevaTenant(p.expression, v) : p.name?.getText().replace(/['"]/g, '') === 'tenant_id'
    )
  if (ts.isArrayLiteralExpression(n)) return n.elements.every((e) => llevaTenant(e, v))
  if (ts.isConditionalExpression(n)) return llevaTenant(n.whenTrue, v) && llevaTenant(n.whenFalse, v)
  if (ts.isIdentifier(n)) {
    const d = declaracion(n.text, n)
    return d?.initializer ? llevaTenant(d.initializer, v) : false
  }
  if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
    const metodo = n.expression.name.text
    const fn = n.arguments[0]
    if ((metodo === 'map' || metodo === 'flatMap') && fn && (ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)))
      return devuelve(fn, v)
    if (metodo === 'filter' || metodo === 'slice') return llevaTenant(n.expression.expression, v)
  }
  return false
}

export function altasSinTenant(fuente, tablasConTenant) {
  const sf = ts.createSourceFile('f.tsx', fuente, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
  const fuera = []
  const visitar = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const { name, expression: origen } = n.expression
      if (
        (name.text === 'insert' || name.text === 'upsert') &&
        ts.isCallExpression(origen) &&
        ts.isPropertyAccessExpression(origen.expression) &&
        origen.expression.name.text === 'from' &&
        origen.arguments[0] &&
        ts.isStringLiteralLike(origen.arguments[0])
      ) {
        const tabla = origen.arguments[0].text
        if (tablasConTenant.has(tabla) && !llevaTenant(n.arguments[0]))
          fuera.push({ tabla, linea: sf.getLineAndCharacterOfPosition(name.getStart(sf)).line + 1 })
      }
    }
    ts.forEachChild(n, visitar)
  }
  visitar(sf)
  return fuera
}

// `scripts/generar-tipos-bd.mjs` nombra las tablas en PascalCase: ContentItems → content_items.
const aSnake = (s) => s.replace(/(?!^)([A-Z])/g, '_$1').toLowerCase()

/** Tablas cuyo `Insert` generado exige `tenant_id: string` (ni opcional ni nullable). */
export function tablasQueExigenTenant(tipos) {
  const sf = ts.createSourceFile('t.ts', tipos, ts.ScriptTarget.Latest, true)
  const tablas = new Set()
  const visitar = (n) => {
    if (ts.isPropertySignature(n) && n.name.getText(sf) === 'Insert' && n.type && ts.isTypeLiteralNode(n.type)) {
      const t = n.type.members.find((m) => m.name?.getText(sf) === 'tenant_id')
      if (t && !t.questionToken && t.type?.getText(sf) === 'string')
        tablas.add(aSnake(n.parent.parent.name.getText(sf)))
    }
    ts.forEachChild(n, visitar)
  }
  visitar(sf)
  return tablas
}
