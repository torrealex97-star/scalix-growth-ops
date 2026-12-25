# Ficha de cambio: Ajustes y Alumnos

> **Construida el 25-dic-2026.** TESTED con tests y navegador simulado con datos inventados (escritorio, móvil y tema
> claro). Falta verla en producción.

| Pantalla           | Antes                                    | Después                                                   |
| ------------------ | ---------------------------------------- | --------------------------------------------------------- |
| Usuarios           | ![Antes](img/v-42-usuarios-antes.png)    | ![Después](img/v-43-usuarios-despues.png)                 |
| Productos          | ![Antes](img/v-44-productos-antes.png)   | ![Después](img/v-45-productos-despues.png)                |
| Atención           | ![Antes](img/v-46-atencion-antes.png)    | ![Después](img/v-47-atencion-despues.png)                 |
| KPIs por cohorte   | ![Antes](img/v-48-kpis-antes.png)        | ![Después](img/v-49-kpis-despues.png)                     |
| Formaciones y hubs | ![Antes](img/v-50-formaciones-antes.png) | ![Después](img/v-51-formaciones-despues.png)              |
| Calidad de clases  | ![Antes](img/v-52-calidad-antes.png)     | ![Después](img/v-53-calidad-despues.png) (con datos)      |
| Integraciones      | Tarjetas grandes, 3.969 px de alto       | ![Después](img/v-54-integraciones-despues.png) (1.336 px) |

Con la misma idea: Reglas de comisión, Niveles del equipo y Feedback.

## Fallos corregidos

- **Usuarios:** si fallaba la lectura de los datos privados, guardar cualquier otra cosa borraba sueldo, fijo y meta.
  Ahora solo se guarda lo que cambia.
- **Productos:** editar una forma de pago apagada la volvía a activar.
- **Reglas de comisión:** una regla caducada parecía en vigor. Se ve el estado real y qué se paga cuando no hay regla.
- **Niveles:** un cambio que no se guardaba se quedaba en pantalla como si sí.

## Qué responde cada pantalla

- **Atención:** a quién escribir hoy, qué le pasa y qué decirle. El detalle se abre al pulsar la fila.
- **KPIs por cohorte:** hasta dónde llegan los alumnos y qué opinan. El orden de las plataformas de origen va plegado.
- **Formaciones y hubs:** quién no tiene todavía su espacio. Un botón por fila; el resto, en «…».
- **Calidad y Feedback:** qué nota ponen, de peor a mejor. Sin votos se dice «Sin valorar», no cero.

Los cálculos de las métricas y los porcentajes de comisión no cambian.
