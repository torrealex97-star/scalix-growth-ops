# Plan de mejoras 2026-12 — lo que IA WINNERS aporta a Scalix

Fecha: 21-dic-2026. Fuente comparada: repo `academiaiawinners-netizen/iawinners-app` (commit `a833e73`).

Objetivo: portar y mejorar en Scalix lo que ya está resuelto en IA WINNERS, sin copiar código ni
migraciones. IA WINNERS es de una sola empresa; Scalix es multi-subcuenta (`tenant_id`, RLS,
supabase-js, service-role con filtro explícito). Cada bloque es una rama corta y un PR, con su
migración probada con `BEGIN … ROLLBACK`, fila en `docs/ACTIVE_HANDOFF.md`, `npm run quality` y
`npm run build` cuando toque rutas o pantallas.

Orden de ejecución acordado: **facturas** y **sesión de Auth** primero; después **recobros**,
**cold calling**, **producto**, **contratos** y **operación**.

Leyenda: ✅ hecho · 🚧 en curso · ⬜ pendiente.

## 1. Cold calling

Estado en Scalix: existen panel de caller (`/llamadas`), panel de equipo (`/cold-calling`),
reparto, tramos por subcuenta, comisiones y reasignación (`lib/cold-calling/*`). Faltan capturas,
reagenda auditada, facturación por caller, atribución tardía y Meet.

| Fase | Qué | Detalle |
| --- | --- | --- |
| CC-1 ⬜ | Arreglos de uso | Sin leads duplicados al repartir (últimos 9 dígitos de teléfono + email, también dentro de la tanda); nota y estado en una sola petición idempotente; orden estable; móvil (botones 44 px, campos 16 px). Sin migración o solo índice. |
| CC-2 ⬜ | Capturas de llamada | Tabla `cold_calling_evidences` con `tenant_id`, subida privada a Storage con ruta idempotente, estado «pendiente» que bloquea el cambio de estado, reintento si falla la red. Revisión con IA opcional (resultado, duración, teléfono visible) apagada por defecto por coste. |
| CC-3 ⬜ | Reagenda con trazabilidad | Reutilizar la reagenda canónica de citas (no duplicar). Guardar fecha y estado anteriores y nuevos en la misma transacción; resetear confirmación; cancelar evento Calendly anterior y reintentar si queda pendiente. |
| CC-4 ⬜ | Atribución tardía | `sales.attributed_launch_id` con auditoría. Solo cambia el informe del lanzamiento; no toca fechas, importes ni comisiones. |
| CC-5 ⬜ | Facturación por caller | Extender el flujo canónico de facturas de colaborador (ya existe) con informe por caller (llamadas, seguimientos, ventas) y aprobación y pago. No crear un segundo sistema. |
| CC-6 ⬜ | Google Meet | Último, y solo con decisión: OAuth por subcuenta, tokens cifrados con el mecanismo existente, cola de reintentos en BD y cron con presupuesto. |

## 2. Recobros con cualquier empresa

Sin depender de una empresa concreta. Núcleo común y adaptadores de canal.

- **Tablas**: `recovery_agencies` (subcuenta, canales api/csv/email, configuración),
  `recovery_cases` (venta, contacto, estado, importes vencidos y futuros congelados al enviar,
  versión), `recovery_case_items` (cuotas), `recovery_events` (historial), `recovery_exports`
  (lotes CSV y correos con huella).
- **Reglas**: un caso abierto por venta; solo deuda vencida real (no cuotas futuras ni monitor
  SeQura salvo que la agencia lo soporte); nada de incobrables ni bloqueos manuales; una fila
  dudosa va a revisión y nunca se asigna sola.
- **Canales**: interfaz `exportar`, `sincronizarEstado`, `importarResultado`.
  - **CSV**: exportar con plantilla versionada y descargar; importar con vista previa, validación
    fila a fila e idempotencia.
  - **Correo**: cron envía el informe CSV a la agencia (registro de envío único) e importa
    respuestas o pagos desde subida manual o Gmail.
  - **API**: adaptador concreto detrás de un interruptor por subcuenta.
- **Cobros recuperados**: se registran como cobro con referencia; la comisión de la agencia va como
  gasto. Al confirmar impago se pausa el acceso y al recuperar se restaura.
- **Pantalla**: pestaña «Recobro» dentro de Morosidad, separada de «propia» y «SeQura».

Fases: RC-1 modelo y listado → RC-2 CSV (funciona el primer día sin integración) → RC-3 correo →
RC-4 API y sincronización → RC-5 pausa y restauración de acceso y comisiones.

Decisiones pendientes del usuario: primera agencia para el adaptador de API; si el correo es solo
de salida o también se leen respuestas automáticamente.

## 3. Producto — capa de éxito del alumno, para cualquier formación

Principio: Scalix **no** sustituye a la plataforma donde vive la formación (GHL, Skool, Whop,
plataforma propia). Scalix es la capa que reúne recursos, seguimiento, recuperación, feedback,
reseñas, referidos y KPIs para **cualquier formación**. Fácil y funcional: sin duplicar cursos ni
contenido, con la regla «un hueco no es un cero» (si la plataforma no está conectada, se dice).

| Fase | Qué | Detalle |
| --- | --- | --- |
| PR-0 ⬜ | Ficha del alumno y su formación | Unir alumno (venta y contacto) con programa, edición o cohorte, fecha de inicio, plataforma donde está la formación y enlace de acceso. Alta manual o importación CSV; sin inventar estados. |
| PR-1 ⬜ | Hub de recursos del alumno | Un solo lugar de fácil acceso con todos los recursos: enlaces a GHL, Skool, Whop o curso propio, grabaciones, documentos, plantillas y biblioteca. Enlace privado por alumno (token), ordenado por etapa del journey, visible solo con acceso activo. |
| PR-2 ⬜ | Journey 0 → éxito | Pasos configurables por formación (ya existe `student_journey_steps`); hitos automáticos (entrega de acceso, primera conexión, módulo completado, sesión asistida, primer caso) y manuales. Tiempo por etapa, estados de éxito y estancamiento. |
| PR-3 ⬜ | Recuperación de desconectados | Señales de inactividad combinables: sin entrar al hub, sin avanzar, sin asistir, impago. Lista de alumnos en riesgo, secuencia de reactivación por correo o WhatsApp con plantillas, registro de contacto y resultado. Las señales de la plataforma de origen entran por webhook, API o CSV cuando exista conexión. |
| PR-4 ⬜ | Atención personalizada | Reglas simples (ej. 7 días sin avanzar, 80 % del curso sin resultado, baja asistencia) que crean tareas al responsable con contexto y una bandeja «necesitan atención hoy». Asignación a CSM. |
| PR-5 ⬜ | Gamificación | Puntos por hitos, rachas, insignias y misiones configurables por subcuenta; ranking opcional por cohorte con opt-in. Clave única por alumno e hito para no contar dos veces. |
| PR-6 ⬜ | Feedback en un solo lugar | Formularios en el hub por formación, módulo o sesión, más NPS, reutilizando el motor actual con ramas y condiciones. Bandeja única de respuestas y notas medias; vinculación por email o ficha; huérfanos a revisión manual. |
| PR-7 ⬜ | Reseñas y video testimonios | Solicitud automática tras un hito de éxito desde el hub; captación de reseña escrita, vídeo (subida o enlace) y permiso de uso; biblioteca de testimonios (ya existe `testimonios`); publicación opcional en landing. Reseña y testimonio no se mezclan. |
| PR-8 ⬜ | Referidos y afiliados | Enlace de referido del alumno y del afiliado sobre el módulo `afiliados` existente; atribución por código/UTM; recompensa configurable; seguimiento de referidos (registrados, activos, pagados). No duplicar el sistema de afiliados. |
| PR-9 ⬜ | KPIs y seguimiento | Activación, avance, éxito, riesgo, recuperación, satisfacción y NPS, reseñas, referidos e ingresos por cohorte. Sin base no hay porcentaje; exportación CSV. |

Conectores de origen (GHL, Skool, Whop, plataforma propia): un adaptador por plataforma con la
misma interfaz; si no hay conexión, la pantalla lo dice y el journey funciona con hitos manuales.
Decisiones pendientes del usuario: orden de conectores y si el ranking de gamificación es público
en la cohorte.

## 4. Contratos — enviar bien desde Scalix

No portar nada de IA WINNERS. Auditar y completar lo propio:

- Reenvío manual y automático; estado que no miente si falla el correo.
- Recordatorio de contrato sin firmar (cron, una vez por tramo, se para al firmar).
- Caducidad o rotación del enlace de firma y regeneración si cambian precio o plan.
- Elegir plantilla por producto o método de pago; si no hay plantilla, error claro.
- Copia firmada descargable y enviada al alumno; evidencia de firma ya existe (IP, hash, fecha).
- Estado del contrato en la ficha de la venta y lista de pendientes.
- Quitar de `/contratos` el mensaje de «tu herramienta de firma» para los flujos que ya firman en
  Scalix; dejar externo solo para legado.
- El texto legal lo revisa una persona: no se cambia sin su OK.

## 5. Operación y calidad

- Sesión de Auth con plazo total de 5 s en middleware, `requireTenant` y layout; 503 con reintento
  en vez de cerrar sesión; normalizar email al entrar. **(rama `fix/sesion-auth`)**
- No cargar credenciales de integraciones durante el build.
- Página de inventario de automatizaciones con pausa y reanudación y aviso si envían mensajes.
- Controles nuevos en Salud del dato: casos de recobro parados, contratos pendientes demasiado
  tiempo, respuestas duplicadas de formularios.
- Pruebas unitarias para lógica pura nueva (máquina de estados de recobro, CSV, validación de
  factura, identidad de formulario).

## 6. Facturas — evitar facturas incorrectas

Scalix ya lee facturas con IA (`lib/ai/invoice-analysis.ts`) y las deja en `needs_review`. Falta la
validación que contrasta lo leído con la ficha. **(rama `feat/facturas-validacion`)**

- Lógica pura `lib/ai/invoice-validate.ts`: IBAN con dígito de control (mod 97), país ↔ IBAN,
  SWIFT/BIC, routing ABA con dígito de control, nombre y NIF del PDF contra la ficha, total y
  número del PDF contra lo declarado, importe contra lo que corresponde por comisiones.
- Resultado por comprobación (verde/rojo), con dos niveles: bloquea aprobar y bloquea cobro.
- Si la IA falla o el PDF no se lee, la subida no se bloquea; solo no hay lectura.
- Conciliación factura contra liquidación, aprobar o rechazar, fecha real de pago y justificante;
  el gasto se crea idempotente y no se cuenta dos veces con el P&L.

## Forma de trabajo

1. `git fetch --prune` y `main` al día antes de cada rama.
2. Fila en `docs/ACTIVE_HANDOFF.md` antes de tocar código; se borra al fusionar.
3. Una migración probada con `BEGIN … ROLLBACK` y registrada tras verificar su efecto.
4. `tenant_id` + RLS en toda tabla nueva; service-role con filtro explícito.
5. `npm run quality`; `npm run build` si toca rutas o pantallas.
6. Relevo en `docs/ACTIVE_HANDOFF.md` con INSPECTED / TESTED / VERIFIED.
