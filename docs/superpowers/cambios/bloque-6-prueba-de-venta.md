# Ficha de cambio: bloque 6, prueba de venta

> **25-dic-2026.** Siete recorridos completos, en ordenador y móvil, con datos inventados. TESTED en navegador simulado y
> con tests. El recorrido de cita a comisión lo ejecuta además `tests/e2e/venta-completa.spec.mjs` en CI.

| Recorrido                                  | Resultado                                                                |
| ------------------------------------------ | ------------------------------------------------------------------------ |
| 1. Entender el negocio al entrar           | Se entiende. En móvil los filtros ocupaban media pantalla: corregido     |
| 2. Conectar una herramienta                | La guía de Calendly mandaba a Vercel y se contradecía: corregida         |
| 3. Cita → venta → cobro → comisión         | Funciona. En móvil, los filtros de Agendas iban uno por línea: corregido |
| 4. Referencia → versión → producción       | Funciona. En móvil la cabecera de Contenido salía cortada: corregida     |
| 5. Campaña con el dinero cobrado           | Funciona                                                                 |
| 6. Lanzamiento y ficha de una colaboradora | La ficha eran ocho cajas con jerga: rehecha                              |
| 7. Alumno en riesgo                        | Funciona: la lista dice por qué y la fila abre su ficha                  |

| Pantalla                  | Antes                                            | Después                                       |
| ------------------------- | ------------------------------------------------ | --------------------------------------------- |
| Ficha de una colaboradora | ![Antes](img/v-71-colaboradora-antes.png)        | ![Después](img/v-72-colaboradora-despues.png) |
| Conectar Calendly         | Había que crear el webhook a mano y tocar Vercel | ![Después](img/v-73-calendly-despues.png)     |
| Móvil                     | ![Antes](img/v-74-movil-antes.png)               | ![Después](img/v-75-movil-despues.png)        |

## Todas las pantallas, en móvil y ordenador

Se han abierto las 85 pantallas en los dos tamaños y se ha mirado cada una en móvil. Corregido:

- **Tareas:** «Nueva tarea» y «Generar con IA» quedaban fuera de la pantalla del móvil. **Carruseles:** igual con «Nuevo».
- **Campañas de colaboradores:** nombre, estado y botones se pisaban en móvil.
- **Comisiones, Biblioteca, Atribución, Instagram y Devoluciones:** pestañas o botones cortados en móvil.
- **Comisiones** e **Instagram:** enseñaban el error técnico en inglés; ahora dicen qué pasa en castellano.
- **Respuestas de alumnos:** sin formularios quedaba vacía; ahora lleva a las plantillas.

El paso de versión a producción (aprobar un borrador crea la pieza y no la duplica) está comprobado con tests, no a mano.

## Al publicar una versión nueva

Quien tenía la app abierta y cambiaba de pantalla veía «Algo ha fallado», y «Reintentar» no lo arreglaba: pedía un
fichero de la versión anterior. Ahora la página se recarga sola una vez y sigue en el mismo sitio. Si aun así falla, el
aviso dice que hay una versión nueva y ofrece recargar.

## Comisión de una colaboradora

Las cifras y su cálculo no cambian. «Sin cobro asociado» agrupa cuotas futuras, devoluciones y ajustes, y solo aparece
cuando hay alguno.
