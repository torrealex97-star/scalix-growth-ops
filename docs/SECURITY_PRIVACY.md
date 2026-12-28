# Seguridad y privacidad — reglas obligatorias

> **Contexto:** este repo puede hacerse público. Todo lo commiteado es legible por cualquiera,
> para siempre. El historial se reescribió el 2026-09-19 precisamente porque se incumplió esto.
>
> **Incidente 2026-09-19 (resumen):** una private key de Google service account, emails reales del
> equipo y de clientes, un webhook secret, credenciales de staging y nombres de clientes vivieron
> en el historial durante días. Se purgó con `git filter-repo` (SHAs nuevos) y se rotaron claves.
> Este documento existe para que no vuelva a pasar.

---

## 1. Regla de oro: la herramienta ≠ los tenants

Este repo es la **herramienta** multi-tenant. Nada que identifique a un tenant concreto pertenece
al código: los datos de cada tenant viven **solo** en su base de datos (Supabase) y en sus env
vars (Vercel). Si un fichero del repo responde "de qué empresa es esto", está mal.

## 1 bis. Aislamiento entre subcuentas: el error que no se puede cometer

Decisión del dueño (28-dic-2026). Una subcuenta **jamás** ve, cuenta ni promedia datos de otra: ni filas, ni respuestas,
ni gasto, ni porcentajes agregados. Es P0 e interrumpe cualquier otro trabajo.

1. Toda consulta con service-role filtra por el `tenant_id` que devuelve `requireTenant()`, nunca por uno que mande el
   cliente.
2. Sin datos propios se dice «sin datos suficientes». Nunca se rellena con datos de otra subcuenta ni de ejemplo.
3. Ante una sospecha se comprueba en la BD, no solo en el código: filas hijas cuyo `tenant_id` no coincide con el de su
   padre, en todas las claves foráneas. El resultado esperado es 0.
4. Una cifra que «no parece nuestra» puede ser propia y estar mal calculada. Se investigan las dos cosas y se dice cuál es.
5. **Candado en la BD** (migración `20261228120000_candado_subcuenta.sql`; activo en producción desde el 28-dic-2026, registrada allí con la versión `20261228121918`): rechaza
   enlazar una fila con un registro de otra subcuenta y cambiar de subcuenta un registro enlazable, aunque el código falle.
   Toda migración que cree una relación termina con `SELECT public.candado_subcuenta_instalar();`
   (`tests/candado-subcuenta.test.mjs`). Comprobación: `SELECT * FROM public.candado_subcuenta_pendientes();` → 0 filas.
   No se usan claves compuestas en relaciones ya existentes: dos claves entre las mismas tablas vuelven ambiguas las
   consultas anidadas de PostgREST. El candado no ve identificadores guardados sin clave foránea ni textos pegados a mano.
6. **Una cuenta externa puede ser de varios negocios.** De GoHighLevel solo entran los calendarios escritos en
   Integraciones (`GHL_CALENDARIOS`), por ID o nombre exacto; sin ninguno no entra ninguna cita. La regla vive en
   `lib/ghl/calendarios.ts` y la usan el webhook, el cron y el histórico. La sincronización nunca lista los contactos
   de la cuenta. Un aviso de cita ajena se responde con 200 y no se guarda, tampoco en `raw_events`. Las altas de lead
   sin cita no llevan calendario y no se pueden filtrar así: se controlan en el workflow de GHL que las envía.
7. **Una tabla hija hereda la visibilidad de su padre.** Las cuotas se leen solo si se puede leer su venta (migración
   `20261228180000_cuotas_solo_de_ventas_visibles.sql`, pendiente de aplicar). `payment_plans` queda abierta en la
   subcuenta a propósito: es la lista de precios y hace falta para registrar ventas.

**Dentro de la subcuenta, el recorte por puesto va en el servidor.** Ocultar una pantalla o filtrar en el navegador no
protege nada: Cobros mandaba a la setter la cartera entera y la escondía a medias. Toda ruta con service-role pide la
pantalla (`requirePantalla`) o filtra por dueño (`lib/auth/acceso-por-propiedad.ts`) antes de responder.

**Setters, closers y colaboradoras ven todas sus pantallas de venta, y en ellas solo sus leads** (regla del dueño,
dic-2026). Un lead es suyo si es su setter, su closer, quien lo agendó en frío, o si está atribuido a su ficha de
colaboradora; las cuatro suman. La regla vive en `esAjena`, y no se vuelve a escribir en cada pantalla: `filtroDeLoMio` en
el navegador, `esVentaAjena` en las rutas de una venta. `data_scope = 'team'` no la amplía para estos tres puestos.

## 2. Nunca commitear (lista cerrada)

- **Credenciales de cualquier tipo**, incluidas las "de staging" o "solo para tests":
  contraseñas, claves API, private keys (Google/AWS/PEM), webhook secrets, tokens de terceros,
  DSNs, recovery codes, contraseñas por defecto hardcodeadas.
- **Datos de negocio:** leads, clientes, ventas, testimonios, contratos, grabaciones, listas de
  emails, dumps SQL con datos reales, fotos de clientes.
- **Identidad de personas reales** (equipo o clientes): nombres, emails, teléfonos, IDs de
  usuario, rutas de disco con nombre personal (`/Users/juanperez/...`), hostnames personales.
- **Infraestructura de un tenant:** dominios de producción, subdominios de Vercel/Supabase,
  merchant references, IDs de organizaciones externas (Calendly, Meta, GHL).

## 3. Qué hacer cuando necesites un ejemplo

- Placeholders neutros: `tu-tenant`, `academia-demo`, `usuario@ejemplo.com`, `+34 XXX XXX XXX`,
  `notificaciones@tu-dominio.com`, `<proyecto-supabase>`.
- Datos de prueba con el seed (`scripts/seed-demo.mjs`), **nunca** exportaciones reales.
- Los tests usan fixtures evidentes (`sk_test_1234567890`) y además verifican que los mensajes de
  error redactan secretos (`tests/metrics/sync-runs.test.mjs`).
- Si un doc operativo necesita una credencial: escribe "ver gestor de contraseñas / Vercel
  dashboard" y **nunca** el valor.

## 4. Antes de cada commit

- Revisa el diff buscando emails reales, nombres, dominios y tokens (ojo a los comentarios).
- El CI ejecuta gitleaks y bloquea secretos; en local puedes correr
  `gitleaks protect --redact --staged` antes de `git commit`.
- `.gitignore` cubre `.env*`; **nunca** uses `git add -f` para forzar uno.

## 5. Si un secreto llega a un commit

1. **Privado hoy ≠ privado mañana** (merge, fork, cambio de visibilidad, descarga de un
   colaborador). Un repo privado no justifica nada.
2. **Rota la credencial primero** — el push no deshace la exposición, y la rotación hace
   irrelevantes las copias que existan.
3. **Purga el historial** con `git filter-repo` (`--replace-text`, `--path --invert-paths`):
   borrar el fichero en HEAD **no** elimina los commits viejos. Después: force-push y borra
   ramas/tags remotas que retengan SHAs viejos. Los blobs purgados quedan marcados con el
   marcador de redacción y conviene repararlos después con un pase de `--replace-text` que
   los convierta en placeholders legibles.
4. Los `refs/pull/*` de GitHub retienen commits viejos ~90 días y no se borran con git: para
   exposiciones graves, contacta con GitHub Support o recrea el repo desde el historial limpio.

## 6. Datos personales en los metadatos de git

- Mensajes de commit, autores y docs no llevan datos personales. Autor canónico configurado:
  `alex@growthops.dev` (mailmap del repo).- Al reescribir historial, recuerda: filter-repo espera `viejo==>nuevo` o línea simple en
  `--replace-text` (un tabulador en el fichero de reglas lo vuelve literal y el reemplazo es
  silenciosamente nulo), y tras un fast-import conviene `git reset --hard HEAD`.
