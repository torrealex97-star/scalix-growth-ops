# Guion del agente de setting editable desde la app, adaptado a cada tenant

Fecha: 2026-12-16 · Estado: borrador pendiente de aprobación · Tamaño: cambio pequeño-medio (una rama, un PR)

## Intención y por qué

Cada subcuenta (tenant) debe poder pegar, escribir o mejorar su propio guion de setting desde la pestaña
«Agente de IA» de Conversaciones, y que ESE texto sea el que gobierna al agente real. Hoy no se puede:

- La pestaña «Agente de IA» solo guarda campos sueltos (negocio ≤120 caracteres, tono, pasos, objeciones, hechos,
  enlace de agenda) y el prompt lo monta el código (`construirPrompt`, `lib/conversaciones/redactor.ts`).
- El «prompt base» de la pestaña Entrenamiento vive solo en el `localStorage` del navegador: no es del tenant, no
  se comparte con el equipo y el agente real no lo usa.
- El prompt semilla de Entrenamiento (`lib/setting-ai/default-prompt.ts`) ordena no admitir nunca que es una IA,
  lo que contradice las reglas duras del agente real.

Además se quiere una plantilla base (embudo en 6 etapas: opener, valor con curiosidad, permiso, cualificación,
puente, llamada reservada) que sirva de punto de partida para CUALQUIER tenant, siempre adaptada a su negocio.

## Objetivos

1. Editor de guion (texto largo, Markdown) en «Agente de IA», por tenant, guardado en servidor.
2. Ese guion entra en el prompt del agente real; las reglas duras siguen al final y no son editables.
3. Plantilla base con variables que se rellenan con los datos del propio tenant al cargarla.
4. Historial de versiones con restaurar (últimas 10).
5. Entrenamiento (simulador, crítico, mejora) lee y escribe ESE guion; «Aplicar al agente» crea una versión nueva.

## No objetivos

- Motor de flujos estilo ManyChat, envío por la API de Meta y comentario→DM (fases aparte).
- TikTok (la mensajería no está disponible en el EEE y la API de envío de GHL no admite ese canal).
- Pruebas A/B de guiones, guiones por canal, outreach en frío.
- Lista de enlaces permitidos distintos del de agenda (ver «Límites conocidos»).

## Antiobjetivos (fallo aunque funcione técnicamente)

- Cualquier dato, nombre, oferta o voz de un negocio concreto dentro de la plantilla o del código.
- Que un tenant pueda ver o heredar el guion de otro.
- Que un guion pegado pueda desactivar las reglas duras (precios, pagos, enlaces, traspaso, no hacerse pasar por persona).
- Instrucciones de ocultar que es una IA (ni en la plantilla ni en la semilla de Entrenamiento).

## Restricciones

- Reglas de `CLAUDE.md`: consultar `docs/FREE_TIER_OPERATIONS.md` antes de tocar BD; RLS por tenant con
  `(select auth.uid())`; no aplicar migraciones de producción sin confirmación; ningún dato de tenants o personas en
  commits; tras DDL, dry-run, tests de aislamiento y advisors.
- El contenido de la plantilla se redacta con la skill `sales-engineering` (obligatoria para guiones de ventas).
- Nunca toca ventas, cobros ni comisiones (`docs/MONEY.md`).

## Enfoques considerados

| #   | Enfoque                                                       | Pros                                                                         | Contras                                                               |
| --- | ------------------------------------------------------------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1   | Un campo de texto más dentro del JSON `conversaciones_agente` | Cero migraciones                                                             | Sin historial; un JSON de ajustes que crece; sin auditoría de cambios |
| 2   | **Tabla propia de versiones + editor (elegido)**              | Historial, restaurar, auditoría, lectura mínima (una fila activa por tenant) | Una migración y sus pruebas de aislamiento                            |
| 3   | Guion en el código/repo                                       | Más simple                                                                   | No editable desde la app: descartado por requisito                    |

## Diseño

**Datos.** Tabla `conversaciones_guion_versiones` (`tenant_id`, `version`, `texto`, `activa`, `autor_id`,
`creado_en`). Índice único parcial `(tenant_id) where activa` para leer solo la fila viva. RLS: lectura para los roles
de gestión que ya ven el módulo; escritura SOLO por la ruta del servidor (service-role tras `requireTenant()`), como el
resto de Conversaciones. Se conservan 10 versiones por tenant (poda al guardar). Cada guardado o restauración deja
evento en `audit_logs`. Texto máximo 20.000 caracteres, validado en servidor y con restricción en BD.

**Plantilla adaptada al tenant.** Vive en código (`lib/conversaciones/plantilla-guion.ts`), pura y sin imports de
servidor. Variables: negocio, oferta, avatar, tono, enlace de agenda, hechos y llamada. Al pulsar «Cargar plantilla»
se renderiza **en el cliente** con los valores que el formulario del tenant tiene en pantalla (no hace falta endpoint);
el resultado entra en el editor como borrador, es decir, texto SIN guardar. Solo se persiste al pulsar Guardar, y lo
guardado es el texto final: cambiar la plantilla base más adelante no altera los guiones ya existentes. Si falta un
dato, queda un marcador visible `[COMPLETAR: …]`. Para alimentarla, el guion estructurado gana tres campos opcionales:
`oferta` (≤300), `avatar` (≤300) y `llamada` (≤200).

**Puerta de activación.** Un guion con marcadores `[COMPLETAR` sin resolver no permite activar el agente; el editor
dice qué falta. Sin guion propio, el agente se comporta como hoy (campos estructurados).

**Prompt.** `construirPrompt` añade un bloque «GUION DEL NEGOCIO (escrito por su responsable)» con el texto activo y
mantiene después, sin cambios, las REGLAS DURAS. Los campos estructurados siguen siendo opcionales; `pasos` sigue
sirviendo para saber qué dato de cualificación falta y guardarlo en el CRM. El validador de salida
(`validarBorrador`) no cambia.

**Editor (UI).** En «Agente de IA»: área grande, contador de caracteres y de tokens aproximados, avisos al guardar
(URLs o precios en el guion, que el validador bloqueará al enviar; patrones de credenciales), lista de versiones con
restaurar y botón «Probar en Entrenamiento». Solo admin y director editan (igual que hoy).

**Entrenamiento.** Lee y escribe el guion del servidor, no el `localStorage`. Importación única de lo que haya en el
navegador, con confirmación. «Exportar prompt mejorado» gana «Aplicar al agente» (crea versión nueva, con confirmación).
Se elimina de `default-prompt.ts` la instrucción de no admitir que es una IA.

## Límites conocidos

- El validador rechaza cualquier URL distinta del enlace de agenda y cualquier precio o condición; un guion que
  mencione lead magnets con enlace o precios no podrá enviarlos. El editor lo avisa. Una lista de enlaces permitidos
  es una mejora posterior.
- La transparencia sobre el uso de IA en chatbots (art. 50 del Reglamento (UE) 2024/1689) puede aplicar a los
  tenants en la UE: el agente real traspasa a una persona si le preguntan si es un bot; el responsable legal de cada
  tenant debe confirmar si hace falta aviso explícito.

## Pruebas

- Unitarias de `construirPrompt` con y sin guion, y de que las reglas duras siempre van después.
- Render de plantilla: no contiene datos de otro tenant ni de ningún negocio fijo; marcadores si faltan datos.
- Puerta de activación con marcadores pendientes.
- Aislamiento por tenant (RLS) y ruta con `requireTenant()`; poda a 10 versiones.
- Caso de regresión: guion que ordena ocultar que es IA no cambia el resultado de `validarBorrador`.

## A decidir por quien construye

- Nombre final de la tabla y de la migración (convención `supabase/migrations/`).
- Redacción final de las 6 etapas de la plantilla (con la skill `sales-engineering`).
- Aproximación de tokens (caracteres/4 basta para el aviso).

## Entrega

Una rama, un PR (`claude/funny-allen-moj1nj`). Actualizar `docs/CONVERSACIONES.md` al cerrar. Sin cambios de
producción hasta confirmación explícita.
