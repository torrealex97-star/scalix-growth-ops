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

Principio: Scalix **no** sustituye a la plataforma donde vive la formación (GHL, Skool, Whop o
plataforma propia). Scalix es una capa **fácil y funcional** que funciona desde el primer día con
datos manuales y enlaces, y que se enriquece cuando se conecta la plataforma de origen. Sirve para
cualquier formación (curso, mentoría, cohorte, membresía) sin duplicar contenidos ni vídeos.

Qué debe dar: todos los recursos en un solo lugar de fácil acceso, seguimiento del journey de cada
alumno de 0 al éxito, recuperación de los desconectados, control de calidad de clases grabadas y en
directo y de profesores, atención personalizada cuando toca, gamificación, todo el feedback en un
solo lugar, reseñas y video testimonios, referidos y afiliados, y KPIs de todo.

### Módulos (cada uno usable solo, todos comparten la ficha del alumno)

1. **Ficha del alumno y su formación.** Alumno (venta y contacto) + formación, edición o cohorte,
   fecha de inicio, plataforma de origen (GHL, Skool, Whop, propia u otra) y enlace de acceso.
   Alta manual o CSV; cuando haya conector, se sincroniza. Sin conector, funciona igual.
2. **Hub de recursos del alumno.** Un solo lugar con todos los recursos: enlaces a la plataforma,
   grabaciones, documentos, plantillas, biblioteca y enlaces. Enlace privado por alumno (token),
   ordenado por etapa del journey, visible solo con acceso activo. Fácil de abrir desde el móvil.
3. **Journey 0 → éxito.** Pasos configurables por formación (ya existe `student_journey_steps`);
   hitos automáticos (acceso entregado, primera conexión, primer módulo, clase asistida, primer
   resultado) y manuales. Tiempo por etapa, estados de éxito y estancamiento.
4. **Recuperación de desconectados y atención personalizada.** Señales combinables (sin entrar al
   hub, sin avanzar, sin asistir, impago) con la regla «un hueco no es un cero». Lista de alumnos
   en riesgo, secuencia de reactivación por correo o WhatsApp con plantillas, registro del contacto y
   su resultado, y bandeja «necesitan atención hoy» con reglas simples que crean tareas al
   responsable (ej. 7 días sin avanzar, 80 % del curso sin resultado, baja asistencia).
5. **Control de calidad de clases grabadas, en directo y profesores.** La sesión se registra como
   evento con enlace (Zoom, Meet, Skool, Whop o grabación), sin alojar el vídeo. El alumno valora
   cada clase y cada profesor con una nota rápida y comentario opcional; el equipo puede añadir una
   checklist de calidad (audio, imagen, orden, claridad, materiales). Medias por clase, por
   profesor y por formación, con muestra visible; aviso de clases o profesores con calidad baja o
   bajadas de nota; sin respuestas, la pantalla dice «sin datos», no cero. Sirve igual para clase
   grabada y en directo.
6. **Feedback en un solo lugar.** Formularios por formación, clase o módulo y NPS, reutilizando el
   motor actual con ramas y condiciones. Bandeja única de respuestas del alumno, de clases y de
   profesores; vinculación por email o ficha; huérfanos a revisión manual; notas medias y NPS
   honestos (NPS 0–10 aparte del resto).
7. **Gamificación.** Puntos por hitos, rachas, insignias y misiones configurables por subcuenta;
   ranking opcional por cohorte con opt-in; clave única por alumno e hito para no contar dos veces.
8. **Reseñas y video testimonios.** Solicitud automática tras un hito de éxito desde el hub;
   reseña escrita, vídeo (subida o enlace) y permiso de uso; biblioteca de testimonios (ya existe
   `testimonios`); publicación opcional en landing. Reseña y testimonio no se mezclan.
9. **Referidos y afiliados.** Enlace de referido del alumno y del afiliado sobre el módulo
   `afiliados` existente; atribución por código/UTM; recompensa configurable; seguimiento de
   referidos (registrados, activos, pagados). No duplicar el sistema de afiliados.
10. **KPIs y seguimiento.** Activación, avance, éxito, riesgo, recuperación, satisfacción y NPS,
    calidad de clases y profesores, reseñas, referidos e ingresos por cohorte. Sin base no hay
    porcentaje; exportación CSV.

### Fases (pocas, cada una entrega valor sola)

| Fase | Qué entra | Valor que ya funciona |
| --- | --- | --- |
| P1 ⬜ | Ficha del alumno y su formación + Hub de recursos | El alumno abre todos sus recursos en un solo lugar desde el primer día |
| P2 ⬜ | Journey 0 → éxito + señales de inactividad + bandeja «necesitan atención» + secuencia de reactivación | Se ve quién avanza, quién se estancó y a quién hay que escribir |
| P3 ⬜ | Control de calidad de clases grabadas y en directo y profesores + feedback unificado con NPS | Todo lo que dicen alumnos y profesores queda en un solo lugar y se mide |
| P4 ⬜ | Gamificación (puntos, rachas, insignias, ranking opt-in) | El alumno tiene razones claras para seguir |
| P5 ⬜ | Reseñas y video testimonios + referidos sobre afiliados | Se piden en el momento de éxito y se les hace seguimiento |
| P6 ⬜ | Panel de KPIs por cohorte y exportación + conectores de origen por prioridad | Foto completa del éxito de cada formación |

Conectores de origen (GHL, Skool, Whop, plataforma propia): mismo contrato para todos; si no hay
conexión, la pantalla lo dice y todo sigue funcionando con hitos manuales y enlaces.

Decisiones pendientes del usuario: qué conector va primero y si el ranking es visible en la cohorte.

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
