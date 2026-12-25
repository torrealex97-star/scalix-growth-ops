# Ficha de cambio: Contratos, Recursos, Actividad y Auditoría

> **Construida el 25-dic-2026.** TESTED con tests y navegador simulado con datos inventados (escritorio, móvil, tema claro
> y rol setter en Enlaces y Biblioteca). Falta verla en producción.

| Pantalla   | Antes                                   | Después                                     |
| ---------- | --------------------------------------- | ------------------------------------------- |
| Biblioteca | ![Antes](img/v-55-biblioteca-antes.png) | ![Después](img/v-56-biblioteca-despues.png) |
| Enlaces    | ![Antes](img/v-57-enlaces-antes.png)    | ![Después](img/v-58-enlaces-despues.png)    |
| Actividad  | ![Antes](img/v-59-actividad-antes.png)  | ![Después](img/v-60-actividad-despues.png)  |
| Contratos  | ![Antes](img/v-61-contratos-antes.png)  | ![Después](img/v-62-contratos-despues.png)  |
| Auditoría  | Códigos internos y los identificadores  | ![Después](img/v-63-auditoria-despues.png)  |

Con la misma idea: contratos de equipo, plantillas, testimonios, grabaciones y contratos de producto.

## Fallos corregidos

- **Actividad:** las llamadas futuras salían las primeras, y «Agendó» llevaba la fecha de la llamada en vez del día en que
  se agendó.
- **Contratos:** un fallo de carga parecía «no hay contratos». El botón «Enviar» no enviaba nada: ahora dice «Marcar como
  enviado».
- **Borrar o cambiar sin permiso** en contratos, enlaces y roleplays parecía funcionar. Ahora se comprueba.
- **Biblioteca:** abrirla lanzaba en segundo plano una preparación de la base de datos que ya no hace falta. Quitada.
- **Enlaces:** dirección veía dos veces la misma lista.
- **Estados de la agenda:** «Se presentó» y «No se presentó» en toda la app.

## Qué responde cada pantalla

- **Biblioteca:** qué llamada escuchar hoy para mejorar. La fila abre la grabación.
- **Enlaces:** copiar el enlace correcto en un toque, también desde el móvil.
- **Actividad:** quién se ha movido esta semana y quién no. Debajo, el detalle.
- **Auditoría:** quién cambió qué, con nombres y palabras normales. La fila abre el antes y el después.
