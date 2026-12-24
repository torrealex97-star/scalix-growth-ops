# Bloque 0: base fiable — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** Que se guarde lo que hoy no se guarda, medir el estado real de la app y entender a cada rol antes de rediseñar.

**Architecture:** Investigación que no toca la app (tareas 1 a 3) y arreglos aprobados: enviar `tenant_id` en las
altas, sin tocar el esquema, y un test que impide repetirlo (tareas 4 a 6). Cada ficha pasa por todos los roles.

**Tech Stack:** Next.js 15 App Router, Supabase JS, `node --test`, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-24-app-lista-para-vender-design.md` · **Fichas:** `docs/superpowers/cambios/bloque-0.md`

## Global Constraints

- **Ningún cambio en `app/`, `components/` o `lib/` sin su ficha en «Aprobado».** Un hallazgo nuevo es una ficha nueva.
- Construir no es publicar: abrir el PR, fusionarlo y desplegar necesitan un sí aparte.
- Todo cambio que se vea lleva imagen de antes y después, aprobada antes de construir.
- Sin migraciones, sin borrar datos, sin retirar pantallas, sin funcionalidades nuevas.
- Repo público: ni clientes, ni personas, ni subcuentas, ni enlaces de Drive. Capturas solo con datos inventados.
- Pruebas que escriben, solo en la subcuenta de pruebas del CI. Nunca en una real.
- Antes de describir lo que hace un rol: SOPs propios y skills primero. Sin documento, «sin evidencia» y se pregunta.
- Evidencia etiquetada como `INSPECTED`, `TESTED` o `VERIFIED`.

## Decisiones del dueño (2026-12-24)

Asistencia: 50 % B2C, 70 % B2B. Cierre: sobre asistidas, luego sobre agendas totales, y sobre ofertas si el dato es bueno.
Setter, triager y cold caller hacen el mismo trabajo, por escrito o por llamada. Mínimo 7 intentos. Soporte en menos de 2 h.
Formación: cada manager gestiona la de su equipo. Detalle en `docs/superpowers/informes/roles.md`.

## Repaso por rol: obligatorio en cada ficha

Antes de presentar o construir una ficha se responde por **cada** rol de esta lista, aunque la respuesta sea «no le afecta»:

CEO · Growth Operator · manager comercial · responsable de marketing · media buyer · contenido y guion · editor · setter ·
setter telefónico (triager, cold caller) · manager de cold calling · closer · customer success · cobros · finanzas · gestoría ·
colaboradora · adscripción.

1. ¿Llega a la pantalla? Se mira en `lib/auth/permissions.ts`.
2. ¿Le deja la base de datos? Se mira en las políticas de producción, no se supone.
3. ¿Qué ve antes y después, y qué hace a continuación?
4. ¿Le cambia una cifra, un aviso o un trabajo que recibe de otro rol?
5. ¿Qué dice su SOP o skill? Sin documento, «sin evidencia» y se pregunta.

## Estado

| Tarea                     | Estado                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------- |
| 1 · Medición de partida   | Hecha: `docs/superpowers/informes/bloque-0-partida.md`                                |
| 2 · Fichas de rol         | Hecha                                                                                 |
| 3 · SOPs contra pantallas | Hecha. Integraciones, sin SOP propio                                                  |
| 4 · Test de altas (C-10)  | Hecha                                                                                 |
| 5 · Altas                 | Hecha                                                                                 |
| 6 · Avisos (C-08, C-09)   | Hecha                                                                                 |
| 7 · Cierre                | Bloque 1 preparado (`cambios/bloque-1.md`). Faltan publicar y verificar en producción |

Fichas nuevas: C-11 a C-16 construidas, con sus dos migraciones aplicadas en producción el 2026-12-24. C-17 (menú de gestoría), C-18 (de la llamada a la venta), C-19 (tarjeta de la agenda) y C-20 (campaña recién creada a la vista), construidas.

**El dueño pide un resumen del plan, lo hecho y lo que falta en cada mensaje.**

**Pasa al bloque 1:** quitar los umbrales de asistencia repartidos por las pantallas (60, 65–70 y 70) y usar uno por
subcuenta según sea B2B o B2C, dato que hoy la app no tiene; añadir el cierre sobre agendas totales; y ordenar las tres
tasas de cierre como ha decidido el dueño.

## Review Focus

1. Usuario con varias subcuentas: el dato se guarda en la que está mirando, no en otra. (Tarea 5)
2. Editor que crea una pieza sin elegir responsable: se le asigna a él y se guarda. (Tarea 5)
3. Campaña con inversión 0: se crea sin apuntar un gasto vacío. (Tarea 5)
4. Alta cuyo objeto está en una variable y no en la llamada: el test también la detecta. (Tarea 4)
5. Fallo al guardar una vista: se avisa y el botón vuelve a funcionar. (Tarea 6)

---

### Task 1: Medición de partida (no toca la app)

**Files:** Create: `docs/superpowers/informes/bloque-0-partida.md`

- [x] **Step 1:** Ejecutar `npm ci`, `npm run quality` y `npm run build`. Anotar resultado, duración y fallos literales.
- [x] **Step 2:** Leer el resultado del último E2E del CI. En este entorno no hay claves de la subcuenta de pruebas, así
      que el recorrido local en navegador queda como «no ejecutado» hasta tenerlas.
- [x] **Step 3:** Diagnosticar los errores de `social-radar` leyendo `integration_sync_runs` (solo lectura, agrupado por
      mensaje y fecha). Escribir causa probable; no corregir. (Resultado: límite de gasto
      del proveedor, no hay ficha de código.)
- [x] **Step 4:** Confirmar en GitHub Actions si la copia nocturna sigue fallando y anotar la fecha de la última correcta.
- [x] **Step 5:** Commit: `docs(bloque-0): medición de partida`.

### Task 2: Fichas de rol (no toca la app)

**Files:** Create: `docs/superpowers/informes/roles.md`

**Produces:** una ficha por rol con los siete campos de la sección 13.1 del diseño y la fuente de cada afirmación (`[SOP]`,
`[Skill]`, `[App]`, `[Tercero]`, `[Inferencia]` o `[Sin evidencia]`). Borrador escrito el 2026-12-24; faltan los
pasos 2 a 6 y los SOPs guardados en la sección Formación de la app. Los bloques 1 a 5 parten de aquí.

- [x] **Step 1:** Leer las skills `sales-engineering`, `marketing-and-copywriting`, `scalix-ventas` y `scalix-kpis`, y los
      SOPs del Drive sobre agendamiento, evergreen, webinars y equipo.
- [x] **Step 2:** Para cada rol, listar lo que ve hoy (`ROLE_ALLOWED_PREFIXES` y `NAV_PAGES` en
      `lib/auth/permissions.ts`) y describir un día normal, hora a hora, con las pantallas que abriría.
- [x] **Step 3:** Contar los pasos de su tarea principal hoy, desde que entra hasta que la termina.
- [x] **Step 4:** Seguir un caso de anuncio a comisión y anotar cada relevo donde se pierde o se vuelve a escribir un dato.
- [x] **Step 5:** Presentar al dueño las fichas con un máximo de cinco preguntas sobre hipótesis que cambien el diseño.
      Corregir con sus respuestas.
- [x] **Step 6:** Commit: `docs(bloque-0): fichas de rol`.

### Task 3: SOPs contra pantallas (no toca la app)

**Files:** Create: `docs/superpowers/informes/sops-contra-pantallas.md` · Modify: `WISHLIST.md`

- [x] **Step 1:** Una tabla por módulo de la sección 8 del diseño, más Contenido: paso del proceso, rol que lo hace,
      pantalla que lo cubre y «cubierto», «a medias» o «no».
- [x] **Step 2:** Pasar a cada fila «cubierto» la prueba de sentido (sección 13.2). Si falla, marcarla «a medias» y decir
      qué pregunta falla.
- [x] **Step 3:** Llevar a `WISHLIST.md` lo que exija funcionalidad nueva.
- [x] **Step 4:** `git diff` a mano: ningún nombre de cliente, persona ni enlace. Commit: `docs(bloque-0): SOPs contra pantallas`.

> **PARADA.** Presentar las fichas C-01 a C-10 y anotar la decisión y la fecha de cada una en
> `docs/superpowers/cambios/bloque-0.md`. Las tareas 4 a 6 hacen solo lo aprobado.

### Task 4: Test que detecta altas sin subcuenta — ficha C-10

**Files:** Create: `tests/tenant-en-altas.test.mjs`, `tests/helpers/altas-sin-tenant.mjs`

**Produces:** `altasSinTenant(fuente: string, tablasConTenant: Set<string>): { tabla: string, linea: number }[]`, con el
AST de `typescript` (ya es dependencia). Mira `.insert()` y `.upsert()` tras `.from('<tabla>')`; acepta objeto, lista,
`.map()` y variable declarada en el mismo fichero, incluido `...payload`. Lo que no pueda resolver cuenta como infracción
y exige una excepción con motivo, como en `tests/tenant-en-consultas.test.mjs`.

- [x] **Step 1: Escribir los tests**

```js
const T = new Set(['targets'])
const casos = [
  ["sb.from('targets').insert({ name: 'a' })", 1],
  ["sb.from('targets').insert({ tenant_id: t, name: 'a' })", 0],
  ["const p = { name: 'a' }; sb.from('targets').insert({ ...p, x: 1 })", 1],
  ["const p = { tenant_id: t }; sb.from('targets').insert({ ...p, x: 1 })", 0],
  ["sb.from('targets').insert(xs.map((x) => ({ tenant_id: t, x })))", 0],
  ["sb.from('targets').insert([{ name: 'a' }])", 1],
  ["sb.from('roles').insert({ name: 'a' })", 0],
]
for (const [fuente, n] of casos) test(fuente, () => assert.equal(altasSinTenant(fuente, T).length, n))

test('ninguna alta de la app olvida la subcuenta', () => {
  assert.deepEqual(infractoresDelRepo(), []) // app/ y components/, menos EXCEPCIONES
})
```

- [x] **Step 2:** `node --import ./tests/register.mjs --test tests/tenant-en-altas.test.mjs`. Esperado: fallan todos, no
      existe `altasSinTenant`.
- [x] **Step 3:** Implementar `altasSinTenant` e `infractoresDelRepo`. Las tablas salen de los `Insert` con
      `tenant_id: string` de `lib/types/database-generated.ts`, no de la foto de septiembre.
- [x] **Step 4:** Repetir. Esperado: pasan los siete casos y el último falla con las siete altas de la sección 4.1 del
      diseño. Si aparece otra real, ficha nueva; no se añade a excepciones para pasar.
- [x] **Step 5:** No commitear en rojo. Se incluye en el commit de la tarea 5.

### Task 5: Enviar la subcuenta en las altas — fichas C-01 a C-07

> **Corrección:** C-04 se construye junto con C-09. La base de datos rechaza los gastos de marketing y, sin aviso,
> quedarían ocultos. Las campañas de prueba y su limpieza se añaden entonces.

**Files:**

- Modify: `app/[tenant]/marketing/contenido/page.tsx:314`, `components/os/ScriptQueue.tsx:209`,
  `app/[tenant]/contratos/page.tsx:115`, `app/[tenant]/marketing/adquisicion/campanas/page.tsx:518`,
  `components/crm/ContactsAllView.tsx:540`, `components/kpi/TargetEditor.tsx:181`, `app/[tenant]/dashboard/page.tsx:928`
- Test: `tests/e2e/altas-subcuenta.spec.mjs` · Modify: `lib/e2e/limpieza.ts` y su test

**Consumes:** `useTenantId()` de `@/lib/tenant-context`. Seis ficheros ya tienen `tenantId`; en `ScriptQueue.tsx` hay que
importarlo y llamarlo.

- [x] **Step 1:** Escribir un E2E por alta: abrir la pantalla, rellenar con el prefijo `E2E alta`, guardar, **recargar** y
      comprobar que sigue ahí. Para `ScriptQueue`, simular con `page.route` solo la respuesta de la IA, no el guardado.
      Añadir: campaña con inversión 100 crea un gasto de 100, y con inversión 0 no crea ninguno.
- [x] **Step 2:** Ampliar `limpiarActividadTenant` con `contact_notes`, `content_items`, `targets`,
      `saved_dashboard_views`, y con las campañas y gastos cuyo nombre empiece por `E2E alta` o `Ads - E2E alta`. Nunca otra
      subcuenta que la del CI.
- [ ] **Step 3 (no se hizo: el arreglo se construyó antes de tener la prueba en navegador):** Ejecutar los E2E **antes** del arreglo, con `npm run test:e2e -- altas-subcuenta --trace off`. Esperado:
      fallan los siete. Sin claves locales hace falta el CI y, por tanto, un PR: pedir permiso al dueño. Si alguno pasa,
      parar y corregir su ficha.
- [x] **Step 4:** Añadir `tenant_id: tenantId` a las siete altas. En `TargetEditor`, solo en el alta, no en `payload`, para
      que editar no pueda mover un objetivo de subcuenta. Nada más en esos ficheros.
- [x] **Step 5:** Ejecutar `tests/tenant-en-altas.test.mjs`, `npm run quality` y los E2E. Esperado: todo en verde.
- [x] **Step 6:** En los E2E, comprobar en la base de datos que `tenant_id` es el de la subcuenta abierta y que la pieza
      creada por un editor queda asignada a él.
- [x] **Step 7:** Commit: `fix: las altas indican su subcuenta (C-01 a C-07, C-10)`.

### Task 6: Avisos que faltan y campañas — fichas C-04, C-08 y C-09

**Files:** Modify: `app/[tenant]/dashboard/page.tsx:918-940`, `app/[tenant]/marketing/adquisicion/campanas/page.tsx:541-545` ·
Test: `tests/e2e/altas-subcuenta.spec.mjs`

- [x] **Step 1:** Imágenes en `docs/superpowers/cambios/img/`. **Esperar su sí.** Después, `tenant_id` en campañas y
      quitar su excepción de `tests/tenant-en-altas.test.mjs`.
- [x] **Step 2:** E2E con el guardado interceptado para devolver error. Esperado antes del arreglo: falla.

```js
await expect(page.getByText('No se pudo guardar la vista. Inténtalo de nuevo.')).toBeVisible()
await expect(botonGuardarVista).toBeEnabled()
await expect(page.getByText('Campaña creada, pero su gasto no está en Finanzas')).toBeVisible()
```

- [x] **Step 3:** Añadir `toast.error` en `handleSaveView` y `toast.warning` cuando `expErr` tenga valor, en lugar del
      «Campaña creada» simple. Textos exactos de las fichas C-08 y C-09.
- [x] **Step 4:** E2E en verde, captura real comparada con la imagen aprobada. Commit: `fix: avisar cuando un guardado falla (C-08, C-09)`.

### Task 7: Cierre del bloque

- [x] **Step 1:** Completar `bloque-0-partida.md` con el después y lo no verificado.
- [ ] **Step 2:** Enseñar al dueño el resultado por ficha. Pedir permiso para publicar.
- [ ] **Step 3:** Tras publicar, comprobar en producción solo con lecturas que entran registros nuevos. Marcar `VERIFIED`.
- [ ] **Step 4:** Preparar el bloque 1: decisiones de métricas con antes y después, e imagen del sistema visual base.
