# Guía de uso de GrowthOps

> Diciembre de 2026. Qué ha mejorado, qué no está terminado y cómo se trabaja con la app cada día.
> El detalle de cada cambio, con imágenes de antes y después, está en `docs/superpowers/cambios/`.

## 1. Qué ha mejorado

| Área               | Antes                                                            | Ahora                                                                                            |
| ------------------ | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Cifras             | Asistencia y cierre cambiaban de una pantalla a otra             | Una sola fórmula en toda la app, y siempre dice sobre qué se calcula                             |
| Volumen            | Al pasar de 1.000 citas o contactos se dejaban de contar filas   | Se leen todas. Si algo no se puede leer entero, lo avisa                                         |
| Agendas            | Cada apertura descargaba todo el histórico                       | Abre con los últimos 30 días y lo futuro; el resto se carga al pedirlo                           |
| Contacto           | Datos sueltos, sin acciones                                      | Ficha con actividad, respuestas del formulario, origen y botones para llamar, escribir y agendar |
| Seguimiento        | No había dónde apuntar cuándo volver a llamar                    | Fecha en dos clics; la campana avisa ese día                                                     |
| Cobros             | Una cuota pagada sin enlazar salía como impago                   | Manda el dinero que ha entrado: ya no se reclama a quien pagó                                    |
| Morosidad          | Los casos se revisaban por chat o en Excel                       | «Por revisar»: se marca qué ha pasado y queda con autor y hora                                   |
| Comisiones         | «Por pagar» dependía del filtro de fechas                        | Qué se paga este mes y a quién                                                                   |
| Finanzas           | Partidas que no sumaban el resultado y errores que salían como 0 | Todas usan el mismo cálculo. Si falla una lectura, lo dice                                       |
| Anuncios           | Gasto por un lado y ventas por otro                              | Por campaña: gasto, llamadas asistidas, ventas, cobrado y cuánto vuelve por cada euro            |
| Contenido          | Tablero vacío y radar parado                                     | Del vídeo viral al guion, al vídeo y a publicarlo, en una sola ficha                             |
| Alumnos            | Doce tarjetas y datos que no se guardaban                        | Abre en quién necesita algo hoy y por qué                                                        |
| Permisos           | Botones que fallaban según el rol                                | Cada rol ve y guarda lo suyo. El manager edita solo su departamento                              |
| Móvil              | Tablas que se arrastraban de lado                                | Barra inferior por rol, listas en fichas y agenda por horas. Se instala como una app             |
| Tareas automáticas | Un fallo de un segundo perdía el día                             | Lo reintentan                                                                                    |

## 2. Qué no está terminado

| Qué                                 | Por qué                                                          | Quién lo desbloquea                            |
| ----------------------------------- | ---------------------------------------------------------------- | ---------------------------------------------- |
| Publicar en redes de verdad         | Probado solo con cuentas simuladas                               | Dueño: primera prueba, un vídeo en Instagram   |
| TikTok, Facebook y otras redes      | Se hará con el Social Planner de GoHighLevel                     | Permiso del token y Codebuff (`PENDIENTES.md`) |
| Mensajes de GoHighLevel al instante | La clave no coincide en los dos lados; hoy entran una vez al día | Dueño                                          |
| Analizar un reel nuevo por enlace   | Apify ha agotado el cupo del mes                                 | Se renueva solo                                |
| Copia de seguridad nocturna         | Faltan dos secretos en GitHub                                    | Dueño                                          |
| «Pedir reseña»                      | Prepara el mensaje, no lo envía                                  | Decisión del dueño                             |
| Editor de vídeo con IA              | Descartado por ahora                                             | —                                              |
| Rol Cobros                          | Existe; su ajuste fino se aplazó                                 | Decisión del dueño                             |

## 3. Cómo se usa, por rol

### Dirección: 10 minutos al día

1. **Dashboard:** cómo va el mes y dónde se frena.
2. **Agendas → Métricas equipo:** asistencia, no-show y cancelación. Se filtra por fuente, campaña, setter y closer.
3. **Finanzas → Morosidad → Por revisar:** en cada caso, «¿Qué ha pasado?» y una opción. Salvo «Ya ha pagado», que
   registra el cobro, solo guarda la decisión: no cobra ni toca Stripe.
4. **Una vez por semana:** Campañas (cuál escalar y cuál cortar) y Comisiones (qué se paga y a quién).

### Setter y llamadas

1. **CRM → Pipeline:** empieza por los atrasados y los de hoy.
2. Abre la ficha, llama o escribe desde arriba y apunta el intento.
3. Si pide tiempo, pon fecha: la campana avisa ese día.
4. **Nueva agenda** para cerrar la cita con el closer.

### Closer

1. **Agendas:** la cita de hoy. Su ficha trae las respuestas del formulario, el guion y lo que se habló.
2. **Al terminar, marca el resultado siempre.** Sin marcar, la cita no cuenta en la asistencia.
3. **Ventas:** registra la venta y su plan de pago. La comisión sale del dinero cobrado, no del contratado.

### Marketing y contenido

1. **Contenido → Radar → «Buscar virales ahora»**, o deja que lo haga cada noche. Lee los perfiles que sigues.
2. En el que interese, **«Hacer mi versión»** y **«Adaptar a mi negocio»**. Crea la pieza con su guion.
3. El editor abre la pieza, sube el vídeo y pulsa **«Listo para revisar»**.
4. Administración, dirección, manager o marketing revisa vídeo y texto, elige red y hora, y pulsa **«Aprobar y publicar»**.
   El editor nunca aprueba lo suyo. La primera publicación de la cuenta la aprueba administración.
5. **Rendimiento:** qué funcionó, comparado con lo normal de tu cuenta.

Antes de empezar: en Configuración, describe el negocio; en Competidores, rellena **«Cómo cierras tus vídeos»** y añade
los perfiles que quieres seguir. Sin eso, los guiones salen genéricos.

**Shorts en YouTube:** hay dos caminos. Lo normal es aprobar cada pieza. La copia automática de reels viene apagada; si se
activa en Integraciones › YouTube, copia en público los que se publiquen desde ese momento, sin pedir aprobación.

### Alumnos (customer success)

1. **Alumnos:** la lista dice quién necesita algo hoy y por qué.
2. **«Escribir»** abre WhatsApp o email con el mensaje preparado y lo deja apuntado. Lo envía la persona.
3. **Atención:** a quién escribir y qué decirle.

### Cobros y gestoría

- **Cobros:** Morosidad, «Por revisar» primero y después «Hoy». Apunta cada intento.
- **Gestoría:** Facturas y Export gestoría.

## 4. En el móvil

- **iPhone:** Safari → Compartir → «Añadir a pantalla de inicio». **Android:** Chrome → menú → «Instalar aplicación».
- Abajo está lo que cada rol usa a diario; el resto, en «Menú».

## 5. Si algo no cuadra

1. **Citas sin marcar:** es la causa más común. Agendas → Tabla → «Pasadas sin marcar».
2. **Cobro sin enlazar:** Finanzas → Cobros & Conciliación. Lo que no cuadra sale primero.
3. **Integración parada:** Configuración → Data Health dice cuál y desde cuándo; en Integraciones, «Probar conexión».
