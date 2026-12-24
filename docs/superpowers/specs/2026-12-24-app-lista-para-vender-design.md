# App lista para vender — diseño del programa de mejora

Fecha: 2026-12-24 · Estado: **pendiente de aprobación, con las condiciones del dueño añadidas (secciones 13 a 15)** · Tamaño: programa de 7 bloques, varios PR por bloque

Prompt y orden de bloques aprobados por el dueño el 2026-12-24 (texto en el anexo). Las cifras de este documento
son `INSPECTED` (lectura de código y del esquema de producción), salvo que se diga otra cosa. No se ha ejecutado la batería de
tests ni se ha abierto la app en navegador para escribirlo.

## 1. Intención

Dejar la app lista para venderse a Growth Operators de infoproductores, agencias y coaches. Un usuario nuevo debe
saber qué pasa en su negocio, dónde pierde dinero y qué hacer hoy, sin que nadie se lo explique.

**Usuario principal:** el Growth Operator que lleva varios negocios. Agencias y coaches usan la misma app con menos
módulos visibles, con los permisos que ya existen.

### Objetivos

1. Ningún flujo principal roto.
2. Una definición, un cálculo y una tarjeta por métrica.
3. Menú corto, sin nombres repetidos, y un inicio útil para cada rol.
4. Contenido como un solo flujo, de la referencia al resultado.
5. Cada módulo resuelve su trabajo principal como lo haría una app dedicada solo a eso.

### No objetivos

- Funcionalidades nuevas, cobro por suscripción, alta autónoma de clientes o precios.
- Cambiar de framework, de base de datos o de librería de componentes.
- Repetir el code review por olas ya cerrado (`docs/CODEREVIEW_PLAN.md`).

### Antiobjetivos (fallo aunque funcione)

- Un panel más bonito con cifras que no cuadran con otro.
- Perder accesos, enlaces guardados o datos al reordenar el menú.
- Cambiar una cifra histórica sin avisar de qué cambió y por qué.
- Datos de un cliente, persona o subcuenta real en código, documentos o capturas.

## 2. Restricciones

- Dinero: manda `docs/MONEY.md` (D1-D13). Este programa no cambia ninguna de esas decisiones.
- Coste: `docs/FREE_TIER_OPERATIONS.md` antes de tocar consultas, crons o caché. Sin sondeos nuevos.
- Privacidad: `docs/SECURITY_PRIVACY.md`. Los SOPs se citan por tema, nunca por cliente ni por enlace.
- Necesitan aprobación expresa: migraciones en producción, borrados de datos y retirada de pantallas.
- Un cambio por PR, reversible. Test de regresión por cada bug.
- Mientras dure el programa sustituye al orden de fases de `docs/plan/`, salvo P0 (seguridad, pérdida de datos,
  aislamiento) y P1 (dinero), que siguen interrumpiendo.

## 3. Enfoques considerados

| #   | Enfoque                                                  | A favor                                                         | En contra                                                                                            |
| --- | -------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1   | Rehacer la app desde cero                                | Libertad total de diseño                                        | Pone en riesgo ventas y comisiones reales; tira 556 ficheros de test y muchas reglas nacidas de bugs |
| 2   | Pulir pantalla a pantalla                                | Resultado visible rápido                                        | Repite 15 veces el mismo arreglo y deja las cifras sin cuadrar                                       |
| 3   | **Base común primero y luego módulo a módulo (elegido)** | Cada módulo hereda métricas, tarjetas y navegación ya resueltas | Los dos primeros bloques lucen menos                                                                 |

## 4. Bloque 0 — Base fiable

### 4.1 Altas que no envían la subcuenta

Siete altas desde el navegador no incluyen `tenant_id`. Consultado el esquema de producción el 2026-12-24: en las seis
tablas la columna es obligatoria, no tiene valor por defecto y ningún trigger la rellena. La base de datos rechaza esos
guardados. Falta reproducirlo en navegador.

| Acción del usuario                   | Tabla                   | Dónde                                                      |
| ------------------------------------ | ----------------------- | ---------------------------------------------------------- |
| Nueva pieza de contenido             | `content_items`         | `app/[tenant]/marketing/contenido/page.tsx:314`            |
| Guardar guion como idea              | `content_items`         | `components/os/ScriptQueue.tsx:209`                        |
| Crear contrato de alumno             | `contracts`             | `app/[tenant]/contratos/page.tsx:115`                      |
| Crear campaña a mano                 | `campaigns`             | `app/[tenant]/marketing/adquisicion/campanas/page.tsx:518` |
| Nota rápida en la lista de contactos | `contact_notes`         | `components/crm/ContactsAllView.tsx:540`                   |
| Crear objetivo                       | `targets`               | `components/kpi/TargetEditor.tsx:181`                      |
| Guardar vista del dashboard          | `saved_dashboard_views` | `app/[tenant]/dashboard/page.tsx:928`                      |

La vista del dashboard además falla **en silencio**: no enseña ningún error.

Trabajo:

1. Reproducirlas en la subcuenta de pruebas. Si alguna no falla, averiguar por qué antes de tocarla.
2. Añadir `tenant_id` en las siete y mostrar el error al guardar una vista.
3. Test de arquitectura que revise toda alta desde `app/` y `components/`, incluidas las que usan una variable
   (`payload`), para que el fallo no vuelva.

### 4.2 Medición de partida

- `npm run quality`, `npm run build` y las 8 pruebas E2E, con el resultado anotado.
- Recorrido en navegador, escritorio (1440) y móvil (390), de los flujos de la sección 9.
- `social-radar` acumulaba 11 ejecuciones con error en 14 días (seguimiento del 23-dic). Alimenta Contenido, así que
  se diagnostica aquí.

### 4.3 SOPs y skills convertidos en criterios

Leer los SOPs del Drive y las skills de Scalix, y dejar una tabla por módulo: paso del SOP → pantalla que lo cubre →
cubierto, a medias o no. Lo no cubierto que exija funcionalidad nueva va a `WISHLIST.md`, no al programa.

**Hecho cuando:** las siete altas funcionan en navegador, el test nuevo está en verde y existen la medición de partida
y la tabla de SOPs.

## 5. Bloque 1 — Métricas

### 5.1 Lo que ya existe y se conserva

`lib/metrics/registro.ts` (definiciones), `lib/metrics/agregados.ts` (cálculo) y `components/metrics/KpiCard.tsx`
(tarjeta que distingue «sin dato» de cero). El trabajo es que toda la app los use, no crear otros.

### 5.2 Decisiones de definición

La recomendación se aplica solo si el dueño la aprueba al empezar el bloque.

| Métrica   | Hoy en la app                                            | `scalix-kpis`                                                | Recomendación                                                                                                                 |
| --------- | -------------------------------------------------------- | ------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| LTV       | Facturación / clientes, en Unit Economics                | Margen bruto por cliente, con recompra                       | Renombrar lo actual a «Facturación por cliente». Reservar LTV para margen y enseñar «—» hasta tener costes de entrega         |
| LTV:CAC   | Facturación por cliente / CAC                            | Margen / CAC, umbral 3:1                                     | Retirar el ratio actual: sale mejor de lo real. Dejar LTGP:CAC, ya definido en el registro                                    |
| ROAS      | Cobrado en el registro; contratado en la tabla por canal | Cobrado atribuido / gasto                                    | Cobrado en todas partes                                                                                                       |
| CAC       | Solo inversión en anuncios                               | Anuncios + equipo + herramientas, o indicar que es de medios | Llamarlo «CAC de medios»                                                                                                      |
| Show rate | Asistidas / (asistidas + no-shows confirmados)           | Asistidas / agendadas con fecha pasada                       | Mantener la fórmula y enseñar al lado las citas sin marcar. Contarlas como no-show castigaría al equipo por un dato que falta |

### 5.3 Reglas de cálculo y presentación

- Ninguna pantalla calcula por su cuenta una métrica que esté en el registro.
- Mismo ámbito, periodo y filtros devuelven el mismo valor en cualquier panel.
- Si dos cifras parecidas son distintas a propósito, llevan nombres distintos.
- Toda tarjeta enseña nombre, valor, periodo y comparación. Al abrirla, fórmula, fuente y última actualización.
- Sin dato: «—» con el motivo. Error de lectura: aviso y reintentar. Nunca 0.
- La muestra pequeña o el periodo sin madurar se avisa con texto, no solo con color.

### 5.4 Una sola tarjeta

Hay unas 15 implementaciones. La canónica es `components/metrics/KpiCard.tsx`. Absorbe de `DashboardKPICard` la
minigráfica y el objetivo, y admite cifras que no están en el registro (por ejemplo, plazas de una formación) pasando
etiqueta y unidad. Las demás se sustituyen por módulos y se borran al quedar sin uso.

### 5.5 Qué responde cada panel

| Panel                                    | Pregunta                                             |
| ---------------------------------------- | ---------------------------------------------------- |
| Inicio                                   | ¿Qué pasa y qué hago hoy?                            |
| Métricas del negocio (`/unit-economics`) | ¿Gano dinero con cada cliente y dónde está el freno? |
| Embudo comercial (`/analitica/embudo`)   | ¿En qué paso se pierden las ventas?                  |
| Campañas y atribución                    | ¿Qué anuncio trae dinero cobrado?                    |
| Funnels                                  | ¿Qué embudo convierte mejor?                         |
| Finanzas                                 | ¿Cuánto entra, cuánto sale y cuánto queda?           |

Una cifra puede salir en dos paneles, pero solo se explica en uno; el otro enlaza.

### 5.6 Test de cuadre

Un juego de datos fijo con venta activa, reembolso parcial, venta cancelada, reserva sin completar, cita sin marcar,
cobro en otra moneda y dos subcuentas. El test comprueba que los paneles que enseñan cash, facturación, ventas, CAC,
ROAS y show rate dan el mismo número. Sustituye la confianza por una prueba.

**Hecho cuando:** definiciones aprobadas, `docs/METRICS.md` al día, test de cuadre en verde, y una nota visible en la
app para cada cifra que haya cambiado de definición.

## 6. Bloque 2 — Menú e inicio

> **Decisión del dueño (2026-12-24), manda sobre 6.1, 6.2 y 7.2:** el menú y el inicio conservan su diseño actual, porque la
> propuesta era plana y perdía mucho visualmente. En todo el plan se ordena sin aplanar: iconos, color, gráficas y
> jerarquía se mantienen, y cada propuesta se enseña sobre una captura real. De este bloque se construyen el submenú que
> no se cierra (I-02) y los avisos agrupados (I-04).

Incluye los avisos de la cabecera: agrupados por persona o asunto ([referencias](../informes/referencia-crm.md)).

### 6.1 Menú

Problemas: tres entradas llamadas «Métricas» o «Métricas y KPIs», dos «Campañas», dos «Cobros» y una sección de
Contenido con 12 entradas.

- Máximo 6 entradas por departamento; el resto son pestañas dentro de la pantalla.
- Nombres por lo que se hace: «Embudo comercial», «Anuncios», «Campañas de colaboradoras», «Cobros a clientes».
- **Las direcciones no cambian.** Los permisos por persona se guardan por dirección, y mover rutas podría dar o quitar
  accesos. Se reagrupa la navegación, no las rutas.
- Quien no tiene acceso a una pestaña no la ve; si solo tiene una, entra directo.

### 6.2 Inicio por rol

Misma dirección (`/dashboard`) y tres zonas, siempre en este orden:

```text
┌ Periodo · Negocio ───────────────────────────────────────────┐
│ CÓMO VA        Cobrado   Ventas   CAC de medios   Show rate   │
├──────────────────────────────────────────────────────────────┤
│ DÓNDE SE FRENA                                                │
│ Oferta → venta: 18 %, antes 26 %.       [Ver las 14 llamadas] │
├──────────────────────────────────────────────────────────────┤
│ QUÉ HACER HOY                                                 │
│ • 6 citas pasadas sin marcar                        [Marcar]  │
│ • 3 cuotas vencidas                                 [Ver]     │
│ • 2 borradores por revisar                          [Revisar] │
└──────────────────────────────────────────────────────────────┘
```

Cifras de ejemplo. El freno sale de `lib/metrics/cuello-botella.ts`; las tareas, de datos que ya existen.

| Rol                | Cómo va                                   | Qué hacer hoy                                           |
| ------------------ | ----------------------------------------- | ------------------------------------------------------- |
| Dirección          | Cobrado, ventas, CAC de medios, show rate | Citas sin marcar, cuotas vencidas, integraciones caídas |
| Closer y setter    | Sus citas, cierres y comisión             | Sus llamadas y seguimientos de hoy                      |
| Marketing y editor | Gasto y agendas; o piezas en curso        | Borradores por revisar, piezas con fecha vencida        |
| Alumnos (CSM)      | Alumnos activos y en riesgo               | Atenciones pendientes                                   |
| Cobros y gestoría  | Cobrado y pendiente                       | Cuotas vencidas, facturas que faltan                    |

Un rol sin acceso a una cifra no la recibe del servidor. No basta con ocultarla. Los roles que hoy no tienen
`/dashboard` siguen entrando en su pantalla actual hasta que el dueño apruebe dárselo.

Para quien lleva varios negocios, el selector de subcuenta sigue como está. Un consolidado entre negocios es
funcionalidad nueva y queda fuera.

**Hecho cuando:** propuesta visual aprobada, un test recorre el menú de cada rol sin enlaces prohibidos ni perdidos, y
cada tarea del inicio lleva a la lista ya filtrada.

## 7. Bloque 3 — Contenido

### 7.1 Problema

Hay buenas piezas sueltas: radar, competidores, análisis de reel, guion con IA, nota de hooks, carruseles y tablero.
Falta el hilo. Solo Competidores llega al tablero. Las oportunidades del radar no tienen botón para usarlas, aprobar
un borrador solo le cambia el estado y «Analizar reel» termina en el análisis.

### 7.2 De 12 entradas a 4

| Sección         | Qué reúne de lo que ya existe                                                          |
| --------------- | -------------------------------------------------------------------------------------- |
| **Descubrir**   | Radar, Competidores, Analizar reel por enlace, Ideas de lo que dicen los clientes      |
| **Crear**       | Borradores por revisar, guion, probar hooks, título y miniatura, carruseles, mi estilo |
| **Producción**  | Tablero editorial y Shorts en cola                                                     |
| **Rendimiento** | Instagram, vídeos cortos, Shorts de YouTube y long form                                |

El contenido de lanzamientos se queda en Lanzamientos, con su guía y su calendario.

### 7.3 Flujo

```text
DESCUBRIR                         CREAR                          PRODUCCIÓN        RENDIMIENTO
┌ Referencia ──────────────┐     ┌ Referencia │ Mi versión ┐    Idea              Views, guardados
│ 6,2× la mediana de su    │     │ Hook       │ Hook  [82] │ →  Guionizado    →   y seguidores de
│ cuenta                   │ →   │ Desarrollo │ Desarrollo │    Grabado …         la pieza, junto a
│ Por qué funciona: hook   │     │ CTA        │ CTA        │    Publicado         su referencia
│ concreto, corte cada 2 s │     │ [Regenerar] [Guardar]   │
│ [Hacer mi versión]       │     └─────────────────────────┘
└──────────────────────────┘
```

- **Buena referencia** = rendimiento frente a la mediana de su propia cuenta, no views absolutas. Se ordena por eso y
  se filtra por plataforma, formato, cuenta y fecha. La cobertura de datos se enseña siempre.
- **«Hacer mi versión»** está en toda referencia y siempre abre el mismo editor. Crea la pieza en «Idea» con enlace,
  transcripción y guion, y no pide volver a pegar nada.
- **Editor:** referencia a la izquierda, mi versión a la derecha, por partes. En móvil, dos pestañas. La nota del hook
  sale mientras se escribe. Regenerar una parte no pisa las demás, y nunca sustituye texto escrito a mano sin avisar.
- **Aprobar un borrador** crea la pieza en Producción.
- **Repetidos:** si ya hay una pieza con esa referencia, se ofrece abrirla o crear otra.
- **Publicado:** al pegar el enlace propio, la pieza enseña su rendimiento.
- Copiar la estructura, no el texto: el guion generado no reproduce frases literales de la referencia.

Los hooks y guiones siguen las skills `scalix-hook-principles` y `marketing-and-copywriting`. El estilo y el contexto
son los de cada subcuenta; nada de la voz de un negocio concreto en el código.

### 7.4 Datos

Sin migración en la primera versión. `content_items` ya tiene `reference_reel_url`, `reference_transcript`, `script`,
`testimonio_id` y `our_reel_url`. El análisis se recupera por la dirección del post, normalizada, dentro de la
subcuenta. La generación reutiliza `instagram/script`, ampliada para aceptar referencias del radar.

Hoy el tablero trae todas las columnas de todas las piezas. Pasa a listar lo necesario por páginas y a cargar guion y
transcripción al abrir.

### 7.5 Fallos previstos

| Caso                           | Qué ve el usuario                                          |
| ------------------------------ | ---------------------------------------------------------- |
| Sin transcripción              | Puede pegarla o escribir su versión desde cero             |
| La IA falla                    | La pieza y el texto se conservan, con botón de reintentar  |
| Miniatura caducada             | Imagen neutra y enlace al original                         |
| Radar sin datos o sin conectar | Qué falta y el botón para configurarlo; no una lista vacía |

**Hecho cuando:** desde una referencia se llega a una pieza guionizada en 3 clics sin copiar y pegar, el recorrido
completo tiene prueba E2E y las 12 direcciones antiguas siguen funcionando.

## 8. Bloques 4 y 5 — Módulos

Referencias: [Twenty, Frappe y Huly](../informes/referencia-crm.md). Ideas, no código.

Cada módulo pasa por el mismo proceso: recorrido real por rol, comparación con 2 o 3 referentes, veredicto por
pantalla (mantener, arreglar, fusionar o retirar), propuesta visual aprobada e implementación.

| Bloque | Módulo                                 | Trabajo principal                                       | Criterio de las skills y SOPs            |
| ------ | -------------------------------------- | ------------------------------------------------------- | ---------------------------------------- |
| 4      | Evergreen: funnels, VSL, formularios   | Ver qué paso del embudo pierde dinero                   | `scalix-vsl`, SOP de evergreen           |
| 4      | Campañas y atribución                  | Decidir qué anuncio escalar o parar                     | `scalix-meta-ads`, `scalix-kpis`         |
| 4      | Lanzamientos                           | Saber si se llega al objetivo y qué falta               | SOP de webinars, `scalix-secuencias`     |
| 4      | Colaboraciones                         | De prospecto a colaboradora con ventas y comisión clara | `docs/MONEY.md` D11-D12                  |
| 4      | CRM, agenda, llamadas y conversaciones | Preparar, atender y seguir cada oportunidad             | `scalix-ventas`, SOP de agendamiento     |
| 4      | Ventas y cobros                        | Registrar una venta sin errores ni dudas                | `docs/MONEY.md`, `sales-engineering`     |
| 5      | Alumnos                                | Detectar quién está en riesgo y actuar                  | `scalix-product-audit`, `scalix-kpis`    |
| 5      | Equipo, comisiones, formación y tareas | Saber quién rinde y cuánto se le debe                   | `docs/MONEY.md` D7-D13                   |
| 5      | Finanzas                               | Cerrar el mes sin hojas aparte                          | `docs/MONEY.md`, `docs/METRICS.md`       |
| 5      | Integraciones y ajustes                | Conectar una herramienta sin ayuda                      | Regla de guía de conexión de `CLAUDE.md` |

Orden dentro del bloque 4: ventas y cobros, CRM, campañas, evergreen, lanzamientos y colaboraciones. Primero lo que
toca dinero.

**Ficheros grandes.** Agendas, integraciones, contacto y venta pasan de 1.700 líneas. Se dividen solo cuando su módulo
se toca, por piezas con sentido propio y con el comportamiento cubierto antes por un test. No hay una fase de
refactorización.

## 9. Bloque 6 — Prueba de venta

Subcuenta de demostración con datos inventados. Una persona que no conoce la app completa, sin ayuda:

1. Entender en un minuto cómo va el negocio y qué lo frena.
2. Conectar una integración siguiendo la guía.
3. Llevar un lead de la cita a la venta y al cobro, y ver la comisión.
4. Encontrar una referencia, hacer su versión y pasarla a producción.
5. Ver qué campaña trae dinero cobrado.
6. Revisar el estado de un lanzamiento y de una colaboradora.
7. Encontrar a un alumno en riesgo.

**Listo para vender cuando:** se completan los siete sin ayuda, sin errores en consola y en móvil los que se usan en
móvil (1, 3, 4 y 7). Lo que falle vuelve a su módulo.

## 10. Calidad común a todos los bloques

- Estados de carga, vacío, error y sin permiso en cada pantalla tocada.
- Teclado, foco visible, etiquetas y contraste AA. El color nunca es la única señal.
- Tokens de diseño y componentes de `components/ui/`. Gráficas según la skill del proyecto.
- Tiempo de carga y peso medidos antes y después en las pantallas tocadas; no pueden empeorar.
- Aislamiento entre subcuentas y permisos probados cuando se toquen consultas.
- Registro de evidencia como `INSPECTED`, `TESTED` o `VERIFIED`.

**Despliegue:** PR pequeños y reversibles. Los cambios de definición de métricas van en PR propio, separados de los
visuales, para poder deshacer uno sin el otro.

## 11. Riesgos

| Riesgo                                          | Respuesta                                                                                     |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Cambiar cifras que el equipo ya usa             | Aprobación previa, nota en la app y antes/después por periodo                                 |
| Otra sesión trabaja en los mismos ficheros      | Alinear con `main` al empezar cada PR y avisar en `ACTIVE_HANDOFF.md`                         |
| El programa crece sin fin                       | Cada bloque se cierra con su criterio; lo nuevo va a `WISHLIST.md`                            |
| Copia de seguridad nocturna fallando (`OPS-04`) | Bloquea cualquier migración hasta que el dueño añada los secretos o haya una copia comprobada |

## 12. Decisiones

**Del dueño, con recomendación y momento:**

| Decisión                                                     | Recomendación                           | Cuándo             |
| ------------------------------------------------------------ | --------------------------------------- | ------------------ |
| Definiciones de la sección 5.2                               | Las de la tabla                         | Antes del bloque 1 |
| ¿El editor ve vídeos cortos y long form? Hoy no tiene acceso | Sí: es quien los produce                | Antes del bloque 3 |
| Pantallas a retirar                                          | Se proponen por módulo, con su uso real | En cada módulo     |

**Tomadas en este diseño, corregibles:** las direcciones no cambian; contenido sin migración en la primera versión; el
consolidado entre negocios queda fuera; ventas y cobros abre el bloque 4; el programa va por delante de las fases de
`docs/plan/`.

**A criterio de quien implemente:** solo lo que nadie nota al usar la app: nombres internos, división de componentes y
datos de prueba. Todo lo demás pasa por la ficha de la sección 14.

## 13. Analizar como piensa quien lo usa

Condición del dueño: antes de juzgar una pantalla, función o métrica se analiza cómo piensa la persona que la usa, qué
necesita y cómo la usaría en su día a día. Todo debe tener sentido para cada rol y en conjunto.

### 13.1 Ficha de rol

Se hace una vez por rol y se reutiliza en todos los módulos.

| Campo                 | Pregunta                                                       |
| --------------------- | -------------------------------------------------------------- |
| Momento               | ¿Cuándo abre la app, con qué dispositivo y con cuánto tiempo?  |
| Pregunta en la cabeza | ¿Qué quiere saber al entrar, con sus palabras?                 |
| Miedo                 | ¿Qué error le haría quedar mal, perder dinero o perder tiempo? |
| Motivación            | ¿Qué le hace sentir que va bien?                               |
| Decisión              | ¿Qué decide o hace después de mirar?                           |
| Fricción              | ¿Dónde duda, repite trabajo o se va a otra herramienta?        |
| Relevo                | ¿De quién recibe el trabajo y a quién se lo pasa?              |

**Norma del dueño:** antes de describir lo que hace un rol se buscan los SOPs propios y las skills. Orden: SOP propio,
skill, código de la app, documento de tercero y, al final, deducción marcada como tal. Sin documento se escribe «sin
evidencia» y se pregunta. Si dos fuentes chocan, decide el dueño; en dinero manda `docs/MONEY.md`.

Cada pantalla, métrica y ficha se repasa con **todos** los roles, uno a uno, con la lista y las cinco preguntas del plan
del bloque: si llega, si la base de datos le deja, qué ve, qué cifra o relevo le cambia y qué dice su SOP.

Las fichas, con la fuente de cada afirmación, están en
[`docs/superpowers/informes/roles.md`](../informes/roles.md). Sustituyen a la tabla de hipótesis que había aquí. Cold
calling, gestoría, adscripción y editor no tienen SOP propio: no se rediseña nada para ellos basándose en esa ficha
hasta que el dueño la complete.

### 13.2 Prueba de sentido

Cada pantalla, función o métrica responde a esto para cada rol que la ve:

1. ¿Qué pregunta suya contesta? Si ninguna, sobra para ese rol.
2. ¿La contesta en cinco segundos, con palabras que él usa?
3. ¿Qué hace después, y puede hacerlo desde ahí?
4. ¿Encaja con lo que venía haciendo y con el paso siguiente?
5. ¿Puede malinterpretarla y tomar una mala decisión?
6. ¿Se contradice con lo que ve otro rol?

**En conjunto:** se sigue un mismo caso de principio a fin (anuncio → lead → cita → venta → cobro → alumno → comisión)
y se comprueba que cada relevo entre roles conserva los datos y el significado.

El análisis psicológico sirve para reducir dudas y errores. No se usa para enganchar, presionar ni avergonzar al equipo.

## 14. Aprobación previa de cada cambio

Condición del dueño: **ningún cambio de la app se hace sin su aprobación previa.** Investigar, medir y escribir pruebas
en la rama no cambia la app y no la necesita. Tampoco una maqueta fuera de la app.

Cada cambio se presenta así, en lenguaje llano:

| Campo                   | Contenido                                       |
| ----------------------- | ----------------------------------------------- |
| Número y nombre         | `C-01 · Crear una pieza de contenido`           |
| Quién lo usa            | Rol y momento de su día (sección 13)            |
| **Antes**               | Qué pasa hoy, con evidencia                     |
| **Después**             | Qué pasará, paso a paso                         |
| Por qué                 | Qué duda, error o pérdida evita                 |
| Efectos en otras partes | Cifras, permisos, avisos o dinero que cambian   |
| Imagen                  | Obligatoria si se ve algo distinto (sección 15) |
| Riesgo y marcha atrás   | Qué puede salir mal y cómo se deshace           |
| Decisión                | Aprobado, con cambios o rechazado, y fecha      |

- Se aprueban por número. Un «sí» vale para las fichas enseñadas, no para lo que aparezca después.
- Si al construir algo difiere de la ficha, se para y se presenta de nuevo.
- Los arreglos técnicos invisibles también llevan ficha, corta.
- Un fallo de seguridad o de dinero se avisa al momento, pero tampoco se corrige sin aprobación.
- Publicar en producción es una aprobación aparte: aprobar la ficha permite construir, no publicar.
- Las fichas viven en `docs/superpowers/cambios/`, sin datos reales.

## 15. Estilo visual: Vercel

Condición del dueño: imagen antes de cada cambio visual y estilo Vercel.

**Fuentes.** Geist, el sistema de Vercel para interfaces de producto (`vercel.com/geist`), para color, letra y
componentes. Tres skills de Vercel, instaladas en `.claude/skills/`, para el trabajo: `building-components` al diseñar
cada componente, `web-design-guidelines` al revisar foco, formularios, contraste y móvil, y
`vercel-react-best-practices` al construir, para que no vaya más lenta. Si una choca con `CLAUDE.md`, manda `CLAUDE.md`.
`vercel.com/design.md` no se aplica a la app: el propio documento la reserva para informes y páginas firmadas por
Vercel, no para interfaces. Se toma el criterio visual; no el logotipo ni la marca de Vercel.

**Qué significa aquí:**

- Blanco, negro y grises. El color de marca de cada subcuenta se reserva para la acción principal y la selección.
- Verde, ámbar y rojo solo para estados, siempre con texto.
- Geist para texto e interfaz. Cifras tabulares, alineadas a la derecha en las tablas.
- Bordes finos en vez de sombras; nada de degradados, brillos ni tarjetas dentro de tarjetas.
- Jerarquía por tamaño, peso y espacio. Una acción principal por pantalla.
- Claro y oscuro con la misma calidad. Textos en español normal, sin mayúsculas al estilo inglés.
- Gráficas con los tokens del proyecto y una sola idea por gráfica.

**Proceso por cambio visual:** captura actual → maqueta con datos inventados, en escritorio y móvil → enseñar antes y
después juntos → aprobación → construir → captura real comparada con la maqueta.

La primera entrega visual es el **sistema base** (color, letra, botones, tabla, tarjeta de métrica y formulario) sobre
una pantalla de ejemplo. Se aprueba una vez y las demás lo siguen; así no se decide el color de un botón cien veces.
Va al empezar el bloque 1, antes de la tarjeta única de métricas.

## Anexo — Prompt aprobado

> **Rol.** Equipo senior de producto, UX, datos e ingeniería de Growth Ops.
>
> **Objetivo.** Dejar la app lista para venderse a Growth Operators de infoproductores, agencias y coaches. Un usuario
> nuevo debe saber qué pasa en su negocio, dónde pierde dinero y qué hacer hoy, sin que nadie se lo explique.
>
> **Alcance.** Sin funcionalidades nuevas. Sí: arreglar, conectar, fusionar, simplificar, renombrar, rediseñar y
> proponer retiradas. Cada módulo debe competir con la mejor app que solo haga eso. Cubre evergreen, lanzamientos,
> colaboraciones, ventas/CRM, contenido, equipo y comisiones, alumnos, finanzas y tracking.
>
> **Fuentes, por autoridad.** (1) Dinero: `docs/MONEY.md`; plan: `docs/plan/`. (2) KPIs: `scalix-kpis` y
> `docs/METRICS.md`; si chocan, se enseña la diferencia y decide el dueño. (3) Proceso: SOPs del Drive y skills de
> Scalix. (4) Estado: `CODEREVIEW_PLAN`, `AUDIT_LEDGER` y `UX_UI_AUDIT`, sin repetir lo cerrado.
>
> **Por cada módulo.** (1) Trabajo principal por rol y pasos que cuesta hoy. (2) Comparación con 2 o 3 referentes.
> (3) Errores reproducidos, con evidencia y gravedad. (4) Veredicto por pantalla: mantener, arreglar, fusionar o
> retirar. (5) Propuesta visual antes de tocar código. (6) Implementación en PRs pequeños, con test por cada bug.
>
> **Contenido.** Un solo flujo: encontrar referencia, entender por qué funciona, crear mi versión, editar, producir,
> publicar y medir. La referencia, su análisis y el guion viajan con la pieza, sin copiar y pegar entre pantallas.
>
> **Métricas.** Una definición, un cálculo y una tarjeta por métrica. Mismo periodo, filtros y métrica dan el mismo
> número en todos los paneles. Toda cifra muestra periodo, fuente y comparación; sin dato es «—», no 0. Cada panel
> responde a una pregunta y lleva al detalle.
>
> **Límites.** Nada de migraciones en producción, borrar datos ni retirar pantallas sin aprobación. Respeta aislamiento
> por subcuenta, permisos, privacidad y coste. Cada cambio mejora un uso, un error o una medición.
>
> **Terminado cuando.** El flujo principal funciona de principio a fin en navegador, en escritorio y móvil, con estados
> de carga, vacío y error; las cifras cuadran entre paneles con un test que lo demuestra; tests en verde y antes/después
> documentado; y se distingue lo inspeccionado, lo probado y lo verificado en producción.
