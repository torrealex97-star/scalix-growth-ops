# Bloque 0 — Fichas de cambio

Formato: sección 14 del diseño `docs/superpowers/specs/2026-12-24-app-lista-para-vender-design.md`.
Nada de esto está hecho. Cada ficha espera decisión del dueño.

**Causa común de C-01 a C-07.** La app guarda sin decir a qué subcuenta pertenece el dato. La base de datos lo exige y
rechaza el guardado (esquema de producción consultado el 2026-12-24; pendiente de reproducir en navegador). El arreglo
es enviar la subcuenta activa. No cambia el aspecto, los permisos ni el esquema. **Marcha atrás:** revertir el PR; lo ya
guardado se conserva.

| Ficha | Quién y cuándo | Antes | Después | Efectos en otras partes | Decisión |
|---|---|---|---|---|---|
| **C-01** Nueva pieza de contenido | Marketing o editor, al apuntar una idea | Rellena el formulario, pulsa crear y sale «Error al crear» | La pieza se crea y aparece en «Idea» | Ninguno | Pendiente |
| **C-02** Guardar guion como idea | Marketing, al revisar un guion de la IA | El guion se genera, pero no llega a Ideas | Llega a Ideas con guion, transcripción y enlace | Ninguno | Pendiente |
| **C-03** Crear contrato de alumno | CSM o dirección, tras una venta | «Error al crear» | El contrato queda en la lista con su estado | Se podrá marcar y seguir como los importados | Pendiente |
| **C-04** Crear campaña a mano | Marketing, al registrar un canal sin conexión | «Error al crear» | La campaña se crea | **Dinero:** si lleva inversión, se apunta también como gasto de publicidad del mes. Ese código ya existe, pero hoy no se llega a él. Bajará el beneficio y subirá el gasto en Finanzas | Pendiente |
| **C-05** Nota rápida en contactos | Setter o closer, entre llamada y llamada | «No se pudo guardar la nota» y se pierde contexto | La nota queda en el contacto | La verá quien ya podía ver las notas de ese contacto | Pendiente |
| **C-06** Crear objetivo | Dirección, al fijar el mes | Sale un error técnico | El objetivo se crea | Los paneles que comparan con objetivo empezarán a enseñarlo | Pendiente |
| **C-07** Guardar vista del dashboard | Dirección, tras ajustar filtros | No pasa nada y **no avisa** | La vista se guarda y queda seleccionada | Ninguno | Pendiente |

## C-08 · Avisar cuando no se guarda una vista

- **Quién:** dirección, al guardar una vista del dashboard.
- **Antes:** si falla, la pantalla se queda igual. La persona cree que lo ha guardado.
- **Después:** sale el aviso de error habitual de la app: «No se pudo guardar la vista. Inténtalo de nuevo.»
- **Imagen:** se enseña antes de construirlo.
- **Decisión:** pendiente.

## C-09 · Avisar cuando el gasto de una campaña no se apunta

- **Quién:** marketing, al crear una campaña con inversión.
- **Antes:** si la campaña se crea pero su gasto no llega a Finanzas, la app dice solo «Campaña creada».
- **Después:** «Campaña creada, pero su gasto no se ha apuntado en Finanzas. Pulsa "Contabilizar en gastos".»
- **Por qué:** sin aviso, el beneficio sale mejor de lo real y nadie lo sabe.
- **Imagen:** se enseña antes de construirlo.
- **Decisión:** pendiente.

## C-10 · Prueba automática para que no vuelva a pasar

- **Quién:** nadie lo ve en la app.
- **Antes:** la prueba actual revisa lecturas y borrados, no altas. Por eso se colaron las siete.
- **Después:** si alguien programa un guardado sin subcuenta, la revisión automática lo bloquea antes de publicar.
- **Decisión:** pendiente.
