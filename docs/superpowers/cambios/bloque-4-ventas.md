# Ficha de cambio: Ventas y cobros

> **Aprobada con imágenes y construida el 24-dic-2026.** TESTED con tests y navegador simulado con datos inventados
> (admin, closer, setter, cobros y colaboradora; escritorio y móvil). Falta verla en producción.

**Se conserva:** el menú, los nombres de las pantallas, los permisos de cada rol y todas las acciones.

## Por rol

| Rol                   | Lo que se pregunta                  | Dónde lo ve ahora                         | Evidencia     |
| --------------------- | ----------------------------------- | ----------------------------------------- | ------------- |
| CEO, growth, finanzas | ¿Cuánto de lo vendido ha entrado?   | Cobros: barra única y meses               | Código        |
| Cobros                | ¿A quién escribo hoy y qué le digo? | Morosidad: «Qué toca hoy»                 | SOP de cobros |
| Closer y setter       | ¿Han pagado mis ventas?             | Cobros y Ventas; un clic abre la ficha    | Código        |
| Marketing             | ¿Qué canal trae ventas?             | Ventas: «De dónde vienen»                 | Código        |
| Colaboradora          | ¿Cómo van mis personas?             | Las mismas tablas, solo con sus contactos | Código        |

## El fallo de fondo

- **Antes:** una cuota pagada sin enlazar a su cobro salía como impago.
- **Después:** manda el dinero que ha entrado (`docs/MONEY.md`, D14). Se ve como «Pagada, falta enlazar» y no se reclama.
  Vale para Cobros, Morosidad, Recobro, Alumnos, comisiones futuras y la proyección de caja.
- «Marcar pagada» se niega si el dinero ya consta, entero o en parte: crearía un cobro y una comisión de más.

## Ventas

| Antes                               | Después                                 |
| ----------------------------------- | --------------------------------------- |
| ![Antes](img/v-01-ventas-antes.png) | ![Después](img/v-02-ventas-despues.png) |

Un solo filtro de fechas (había dos), equipo en un desplegable y los cobros de Stripe por revisar en una línea.

## Cobros

| Antes                               | Después                                 |
| ----------------------------------- | --------------------------------------- |
| ![Antes](img/v-03-cobros-antes.png) | ![Después](img/v-04-cobros-despues.png) |

## Morosidad

| Antes                                  | Después                                    |
| -------------------------------------- | ------------------------------------------ |
| ![Antes](img/v-05-morosidad-antes.png) | ![Después](img/v-06-morosidad-despues.png) |

Las cuotas que lleva la financiera se ven con «Solo control»: ni se reclaman ni suman.

## Reservas

De tarjetas a tabla. El simulador pinta aquí todas las ventas como reservas; en la app solo salen las abiertas.

![Después](img/v-07-reservas-despues.png)
