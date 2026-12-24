# Ficha de cambio: Reseñas, Gamificación, Buscar colaboraciones y paleta de un solo color

> **Imágenes aprobadas y construida el 24-dic-2026.** TESTED con tests y navegador simulado con datos inventados
> (administración, atención al alumno y marketing; escritorio, móvil, tema claro y sin datos). Falta verla en producción.

| Pantalla              | Antes                                     | Después                                       |
| --------------------- | ----------------------------------------- | --------------------------------------------- |
| Reseñas y referidos   | ![Antes](img/v-26-resenas-antes.png)      | ![Después](img/v-27-resenas-despues.png)      |
| Gamificación          | ![Antes](img/v-28-gamificacion-antes.png) | ![Después](img/v-29-gamificacion-despues.png) |
| Buscar colaboraciones | ![Antes](img/v-30-buscar-antes.png)       | ![Después](img/v-31-buscar-despues.png)       |

## Paleta (norma para todas las pantallas)

- Un solo color, el azul de marca. Lo secundario va en gris.
- Ámbar y rojo solo avisan de algo que hay que mirar; verde, solo de algo terminado o cobrado.
- En los estados el color va en el punto; el texto y el borde son neutros. Iniciales y estrellas, sin color.
- Se cambia en las piezas comunes (`components/cobros/tabla.tsx`, `components/marketing/graficas.tsx`), así que también
  llega a Ventas, Cobros, Campañas, Colaboradoras, Funnels, VSL, Formularios y Lanzamientos.

## Reseñas y referidos

- Una fila por alumno con lo que toca hacer. Con un 3 o menos dice «Hablar con…» antes que aprobar.
- Un vídeo sin revisar no se esconde detrás de una reseña ya resuelta.
- «En tu página» exige aprobada, con permiso del alumno y marcada para publicar.
- Pedir una reseña la muestra en el hub del alumno; no envía ningún mensaje, y la pantalla lo dice.

## Gamificación

- «Racha cortada» son dos o más días seguidos que hoy están a cero. Un día suelto no cuenta como racha.
- Misiones y puntos quedan plegados. Marcar una misión se hace desde la ficha del alumno.

## Buscar colaboraciones

- «Por escribir» junta los perfiles nuevos y los que encajan: el servidor admite varios estados a la vez.
- «Dónde contestan más» sale en gris con menos de 10 escritas.
- El detalle por plataforma de reuniones, altas y descartes deja de verse en tabla; los totales siguen en la cinta y en
  los filtros por estado.

## Por rol

- **Dirección y administración:** las tres.
- **Atención al alumno y producto:** Reseñas y Gamificación. Sin acceso a Contactos no se les ofrece ese enlace.
- **Marketing:** el servidor le permite Buscar colaboraciones, pero el menú y la entrada no. Ya era así; pendiente de
  decidir.
