# Pasos que dependen de Alex (26-oct-2026)

Todo lo demás está hecho y en `main`, **incluida la auditoría W0–W13**: se fusionó el 29-nov (`a472ba20`, con
commits de docs encima) y producción sirve ese código (deployment `189abe85`, `READY` + `PROMOTED`). Lo de esta lista no se puede hacer desde el desarrollo
(permisos de base de datos, paneles de terceros o decisiones de negocio); el §6 va primero porque `DB-02` sigue
rompiendo la revisión de Fathom con 42703 en la base real. Orden por impacto. Marca cada paso al terminarlo y avisa
para que se verifique.

## 1. Aplicar las 4 migraciones pendientes (5 min)

Fichero listo: `~/aplicar-migraciones-pendientes.sql` (también están en `supabase/migrations/`).

1. Panel de Supabase del proyecto → **SQL Editor** → **New query**.
2. Pega TODO el contenido del fichero y pulsa **Run**. Orden interno: forms_csm_solo_alumnos → forms_hardening →
   lanzamientos → mcp_reader_conversaciones.
3. Comprueba (pega y ejecuta):
   ```sql
   select to_regclass('public.launches') is not null as lanzamientos,
          exists (select 1 from pg_policies where tablename='forms' and policyname='forms_delete_roles') as forms_endurecido,
          has_table_privilege('mcp_reader', 'public.conversations', 'select') as mcp_conversaciones;
   ```
   Debe devolver `true | true | true`.

Qué hacen: el rol CSM solo ve formularios de alumnos; solo admin/director borran formularios; crea las tablas del módulo
de Lanzamientos; y permite al MCP listar conversaciones (sin mensajes).

## 2. Conectar el MCP en ChatGPT / Claude (5 min)

1. Borra el conector GrowthOps anterior.
2. Crea uno nuevo: URL `https://app.scalixsystems.com/api/mcp`, autenticación OAuth. En ChatGPT termina con
   **Analizar herramientas** → **Crear**.
3. Actívalo en un chat nuevo (**+ → GrowthOps**) y prueba:
   - "Busca el contacto Catalina en GrowthOps" (`search`/`fetch`)
   - "Lista las agendas de esta semana" (`list_appointments`), "las ventas de octubre" (`list_sales`)
   - "Lista las conversaciones abiertas de Instagram" (`list_conversations`, tras el paso 1)
4. Si falla, copia el texto exacto del error: cada intento queda registrado en `mcp_oauth_*`.

## 3. Activar Conversaciones con el agente de IA (30 min)

1. GHL: crea dos workflows ("Customer Replied" y "Message sent") con acción **Custom Webhook** a
   `https://app.scalixsystems.com/api/<tu-subcuenta>/evergreen/webhooks/ghl-mensajes` y la cabecera `x-ghl-secret`
   con el MISMO secreto que en la app (guía en Integraciones › GoHighLevel › «Eventos en tiempo real»).
2. Verifica en una cuenta real: que el token tiene lectura de conversaciones y mensajes, y que el cuerpo del webhook trae
   `conversationId, messageId, contactId, direction, messageType, body, dateAdded`.
3. **Conversaciones → Agente de IA** (admin/director): guion, enlace de agenda en `https`, topes y horario. Deja
   «autónomo» apagado.
4. Activa el agente y pon UNA conversación de prueba en «Borrador»; aprueba los borradores a mano. Solo cuando sean buenos,
   permite el modo autónomo y úsalo en conversaciones concretas.
5. Opcional: casilla de reparto automático (round-robin) y respuestas rápidas desde la bandeja.

## 4. Pendientes del propietario

| #   | Qué                     | Cómo                                                                                                                                                                                                        |
| --- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Experimento A/B del VSL | Pegar el snippet de `docs/VSL_AB_OCT26.md` en vibepreview (crítico el 2-nov)                                                                                                                                |
| 2   | Backup nocturno         | Añadir los secretos `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE` en GitHub (Settings › Secrets › Actions); sin ellos falla cada noche                                                                        |
| 3   | Calendly                | Crear la suscripción de webhook (`POST /webhook_subscriptions`); hoy las citas solo entran por el cron diario                                                                                               |
| 4   | Typeform                | Añadir los campos ocultos `utm_source`, `utm_medium`, `utm_campaign`, `ref` a la URL del formulario y `purpose=feedback` en los de feedback                                                                 |
| 5   | Meta CAPI/Pixel         | Decidir si se activa (Pixel ID + token `ads_management` + `META_CAPI_ENABLED`); volver a pegar `META_APP_SECRET` y `RESEND_API_KEY`                                                                         |
| 6   | Resto                   | Cada closer conecta Fathom y Google Calendar; 48 asistencias por marcar; un contrato «Firmado fuera»; GA4; orígenes del píxel; rate limiting en Cloudflare; protección de contraseñas filtradas en Supabase |
| 7   | Probar tras desplegar   | Un email real desde Configuración › Correos; un cobro con otro correo; un formulario público; Contactos/Agendas como closer                                                                                 |

## 5. Decisión pendiente

- **SDK de Anthropic 1.x**: quita `temperature` de `messages.create` y rompe `lib/ai/provider.ts`. Migrar a mano con pruebas
  cuando quieras; Dependabot ya lo ignora.

## 6. Migraciones renombradas y lo externo de la auditoría (29-nov)

> **✅ Hecho el 29-nov por Buffy, contra la base real (MCP de Supabase), con dry-run `BEGIN … ROLLBACK` previo.**
> `20260921110000` se aplicó y registró: `contact_id` creada (`ON DELETE SET NULL`), índice
> `fathom_match_review_tenant_contact_idx` e **69 de 177** filas vinculadas (las 108 restantes son correos de gente sin
> ficha: `contact_id` queda NULL por diseño). `20260919231000` se **registró sin re-ejecutar su cuerpo**: el índice HNSW
> y la búsqueda híbrida ya estaban vivos, y su `CREATE OR REPLACE` habría sustituido la variante de 5 argumentos —hoy un
> envoltorio que delega en la de 6, que es la que tiene `p_types` y el gate de subcuenta— por una versión anterior sin
> ese filtro. `npm run tipos:bd` regenerado (147 relaciones, ya con `contact_id`). Total registrado: **127**. Lo que
> **queda** de este apartado es solo el punto 1 (`W2-01`). Los pasos 2–4 se dejan escritos por si hay que reproducirlo en
> otro proyecto.

El repositorio ya está corregido: **150 ficheros con 150 versiones únicas** (`tests/migraciones-versiones-unicas.test.mjs`
lo vigila). **No ejecutes `supabase db push` a secas**: el historial tenía **62 versiones de disco sin fila y 39 filas sin
fichero** en la medición del 27-nov (`W2-01`); el 29-nov quedó cerrado en **0 ficheros sin fila y 13 filas sin fichero
clasificadas** (`docs/AUDITORIA_DRIFT_MIGRACIONES.md`), pero el CLI sigue sin ser la herramienta para este historial.
Aplica SOLO ficheros sueltos, cada uno en su transacción y con su registro en `supabase_migrations.schema_migrations`.

Los dos ficheros asumen `pgvector` instalado (el `GRANT` final usa el tipo `vector`; Supabase lo trae de serie: si
`Database → Extensions` no lo tiene, actívalo antes). Y el `VERIFY` del segundo aborta la transacción entera si el
backfill no vincula nada: si ves ese error, no quedó nada aplicado —se investiga la normalización de correo, no se
reintenta a ciegas—.

1. **✅ Hecho el 29-nov (W2-01).** Los 150 ficheros están registrados y el historial no tiene nada
   aplicable pendiente: `npm run auditar:drift` clasifica cada fichero contra el catálogo real y
   `scripts/reconciliar-drift-migraciones.mjs` renumeró 26 filas (mismo SQL que su fichero), registró 35
   migraciones con efecto verificado y eliminó una fila duplicada. Las 13 filas sin fichero que quedan
   están clasificadas con evidencia en `docs/AUDITORIA_DRIFT_MIGRACIONES.md` (11 efecto vivo, 2 del
   esquema `career` creado y eliminado). Lo único que sigue siendo decisión tuya: el data repair de
   `20261009200000` — **9 ventas** posteriores siguen cumpliendo la regla y enlazarlas mueve atribución
   de comisiones; no se ejecutó.

2. _(Referencia, ya ejecutado)_ SQL Editor → New query. Pega el contenido íntegro de
   `supabase/migrations/20260919231000_knowledge_embeddings.sql` dentro de:

   ```sql
   begin;
   -- aquí, el contenido íntegro del fichero
   insert into supabase_migrations.schema_migrations (version, name)
   values ('20260919231000', 'knowledge_embeddings');
   commit;
   ```

3. _(Referencia, ya ejecutado)_ Igual con `supabase/migrations/20260921110000_f6_fathom_match_review_contact_id.sql`, con
   `('20260921110000', 'f6_fathom_match_review_contact_id')`. Sin esto, el upsert de revisión de Fathom sigue fallando con
   42703 y una reunión ambigua no se registra para revisión (`DB-02`). El `VERIFY` final lanza `RAISE EXCEPTION` si
   había filas casables y no vinculó ninguna: en ese caso el `rollback` deja la base como estaba.

4. _(Referencia, ya ejecutado)_ Refresca el esquema y el espejo de tipos: `notify pgrst, 'reload schema';`. Después, en el repo, `npm run tipos:bd`
   (`scripts/generar-tipos-bd.mjs`: lee el OpenAPI de PostgREST con `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` de
   `.env.local`, nunca imprime la clave) y **commitea** `lib/types/database-generated.ts`. Sin ese paso el espejo se queda
   sin `contact_id`; `tests/esquema-tenant-invariante.test.mjs` vigila que no envejezca.

5. _(Comprobación, ya pasada el 29-nov)_ Comprueba que quedó aplicado y registrado:

   ```sql
   select column_name from information_schema.columns
    where table_name = 'fathom_match_review' and column_name = 'contact_id';
   select version, name from supabase_migrations.schema_migrations
    where version in ('20260919231000', '20260921110000');
   ```

   Debe devolver la columna y las dos filas. Después, en `W2-01`, `supabase migration list` y conciliar a mano las 62
   versiones sin fila y las 39 filas sin fichero que había en la medición del 27-nov (registrar las aplicadas de facto;
   nunca reaplicarlas; la lista puede haber cambiado si se aplicó algo desde entonces).

### Resto que depende de ti

| ID        | Qué falta                                                            | Cómo                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| OPS-01    | Los 11 workflows de Actions fallan a los 3 s por facturación         | GitHub → Billing: pagar o levantar el límite de gasto                                                                                                                                                                                                                                                                                                                   |
| OBS-01    | Sentry no tiene ningún issue histórico                               | Revisar `NEXT_PUBLIC_SENTRY_DSN` en Vercel Production y provocar un error de prueba                                                                                                                                                                                                                                                                                     |
| INT-01    | Tokens de Meta/Instagram caducados o sin `ads_read`                  | Reconectar en Integraciones y volver a autorizar `ads_read`                                                                                                                                                                                                                                                                                                             |
| REF-01    | Devoluciones acumuladas sin tope ni idempotency key                  | Elegir A/B/C en `docs/DECISIONES-PENDIENTES-ALEX.md` §1; después, ~1 sesión de implementación                                                                                                                                                                                                                                                                           |
| PERF-01   | `appointments`: OR entre roles impide índice para `ORDER BY … LIMIT` | Hoy 10–17 ms con ~800 filas; decidir el rediseño solo si crece (o medir de nuevo y dejarlo)                                                                                                                                                                                                                                                                             |
| TRK-01(a) | La landing (GHL) no carga `embed/loader.js` ni el player             | Pegar el loader en la landing; la parte de código del arreglo ya está hecha                                                                                                                                                                                                                                                                                             |
| W2-04     | `anon` conserva INSERT/UPDATE/DELETE en 114 tablas                   | En SQL Editor **como `postgres`**: `revoke insert, update, delete, truncate on all tables in schema public from anon;` y, para las tablas futuras, `alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon;`. Repetir el advisor hasta 0 (los defaults solo cubren objetos que cree el mismo rol que ejecuta el `alter`) |
| W2-06     | Protección de contraseñas filtradas desactivada                      | Supabase → Authentication → Providers → activar «leaked password protection»                                                                                                                                                                                                                                                                                            |
