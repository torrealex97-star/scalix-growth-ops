# Ficha de cambio: Seguimiento

> **Aprobada con imagen y construida el 24-dic-2026.** TESTED con tests y navegador simulado con datos inventados
> (admin, closer, setter, colaboradora y cobros; escritorio y móvil). Falta verla en producción.

**Se conserva:** las seis columnas, arrastrar, la vista de tabla, las notas y los permisos de cada rol.

| Antes                                    | Después                                      |
| ---------------------------------------- | -------------------------------------------- |
| ![Antes](img/v-08-seguimiento-antes.png) | ![Después](img/v-09-seguimiento-despues.png) |
| Tabla: lista con botón «Ver ficha»       | ![Tabla](img/v-11-seguimiento-tabla.png)     |
| No había dónde apuntar cuándo volver     | ![Fecha](img/v-10-seguimiento-fecha.png)     |

## Qué hace

- **Cuándo toca volver a hablar:** atrasados, hoy, seis días, después y sin fecha. Pulsar un día filtra.
- **Poner fecha** en dos clics, con lo que dijo la persona: se añade a las notas sin borrar nada.
- **La campana** avisa el día que toca. No hay cron nuevo ni correo: es una lectura acotada al abrir la app.
- Al cerrar o descualificar, la fecha se quita sola y deja de avisar.
- En la tabla, la fila entera abre la ficha de la persona. La cita se abre desde el menú ⋯.

## Por rol

| Rol                         | Lo que se pregunta               | Qué puede hacer                            |
| --------------------------- | -------------------------------- | ------------------------------------------ |
| Closer, setter, cold caller | ¿A quién llamo ahora?            | Poner fecha y mover, solo en sus citas     |
| CEO, growth, manager        | ¿Se está quedando alguien atrás? | Ver a todo el equipo y filtrar por persona |
| Colaboradora                | ¿Cómo van mis personas?          | Solo mirar                                 |

## Datos

Columna nueva `appointments.followup_at` (vacía en todas las citas existentes) y un índice por subcuenta y fecha:
`supabase/migrations/20261224170000_appointments_followup_at.sql`. Cada cambio queda en `audit_logs`.
