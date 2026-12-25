# Ficha de cambio: resto de Ajustes, Data Health y Prospección

> **Construida el 25-dic-2026.** TESTED con tests y navegador simulado con datos inventados (escritorio y móvil, tema claro
> en Data Health y rol setter en Prospección). Falta verla en producción.

| Pantalla      | Antes                                           | Después                                        |
| ------------- | ----------------------------------------------- | ---------------------------------------------- |
| Data Health   | ![Antes](img/v-64-data-health-antes.png)        | ![Después](img/v-65-data-health-despues.png)   |
| Sugerencias   | Una tarjeta grande con formulario por propuesta | ![Después](img/v-66-sugerencias-despues.png)   |
| Socios        | Formulario siempre abierto y lista              | ![Después](img/v-67-socios-despues.png)        |
| Prospección   | Diez cajas con un número cada una               | ![Después](img/v-68-prospeccion-despues.png)   |
| Subcuentas    | Todo desplegado y con identificadores internos  | ![Después](img/v-69-subcuentas-despues.png)    |
| Cancelaciones | Cajas de cifras y desplegables de colores       | ![Después](img/v-70-cancelaciones-despues.png) |

Con la misma idea: Conocimiento IA, Programa de colaboradores, Datos de empresa y Control de plataforma.

## La comisión de una colaboradora se pacta con ella

Decisión del dueño (`docs/MONEY.md`, D11). No hay un porcentaje general.

- El alta pública ponía un 20 % y enviaba un contrato con él. Ahora la persona entra **sin % pactado** y sin contrato.
- Dirección pone el acordado en Usuarios y envía el contrato desde Contratos de equipo.
- Cambiarlo en Usuarios no tenía efecto si la persona ya tenía ficha, porque manda el de la ficha. Ahora se guarda ahí y
  queda en Auditoría. Las ventas ya hechas conservan el suyo.

## Fallos corregidos

- **Empresa y Programa de colaboradores:** si fallaba la lectura, guardar borraba los datos. Ahora no deja guardar.
- **Socios, Sugerencias y Motor de IA:** un fallo de carga parecía «no hay nada».
- **Prospección:** «% agendadas» se calculaba distinto en el total y por persona. Ahora es citas entre conversaciones.
- **Cancelaciones:** la lista para elegir alumno se cortaba en 300 contactos; ahora salen todos los que han comprado.
  Cambiar el resultado sin permiso parecía funcionar.
- **Contratos:** sin contratos, el botón de alta salía dos veces.

## Roles

Socios, Data Health y los ajustes siguen cerrados para setter. Prospección la ve igual que antes. Los permisos no cambian.
