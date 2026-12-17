# Avisos a GoHighLevel desde la app

La app sabe cosas que GHL no: una cuota vencida sin cobrar, una venta sin ningún pago, una suscripción de Stripe que
termina antes de la última cuota. En vez de montar un sistema de mensajes propio, **la app pone una etiqueta en la ficha
del contacto en GHL** y los workflows que ya tienes (WhatsApp, SMS, email, tarea al closer) reaccionan.

A GHL solo viaja la **etiqueta**. Nunca importes ni datos del cobro.

## Etiquetas

| Etiqueta                        | Cuándo la pone la app                                            |
| ------------------------------- | ---------------------------------------------------------------- |
| `app-cuota-vencida`             | Cuota vencida hace más de 3 días y sin cobro cerca de su fecha   |
| `app-venta-sin-pago`            | Venta activa (no reserva) de hace más de 3 días sin ningún cobro |
| `app-suscripcion-termina-antes` | La suscripción deja de cobrar antes del vencimiento de cuotas    |

## Cómo se usa

1. **Ensayo** (no toca GHL): `POST /api/{subcuenta}/evergreen/finanzas/integridad/avisar-ghl` con cuerpo `{}`.
   Devuelve cuántos contactos se etiquetarían por etiqueta, cuántos no tienen ficha en GHL y cuántos no se pudieron atar a un contacto.
2. **Aplicar**: el mismo POST con `{"confirmar": true}`. Máximo 100 contactos por llamada; si quedan, devuelve `pendientes` y se repite.
   Solo admin y director. Deja traza en `audit_logs` (`ghl_tags_integrity`).
3. Si el token de GHL no tiene escritura de contactos (`contacts.write`) la llamada se detiene en el primer 401/403 y lo explica.

## Workflow en GHL (se crea una vez por etiqueta)

- **Disparador**: «Etiqueta añadida» → la etiqueta de la tabla.
- **Acciones**: lo que quieras (mensaje al cliente, aviso al equipo, tarea).
- **Último paso**: «Quitar etiqueta» con esa misma etiqueta. GHL solo dispara al **añadir** una etiqueta que no estaba: si se queda puesta,
  el siguiente aviso del mismo tipo no volvería a disparar nada.
