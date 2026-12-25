# El móvil, como una app

Pedido: «Estas pantallas de móvil deben funcionar tan cómodo como si tuviera una app en el teléfono».

![Antes y después](img/v-76-movil-como-app.png)

| Qué                  | Antes                                                 | Ahora                                                                                     |
| -------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Moverse              | Botón de menú arriba a la izquierda, lejos del pulgar | Barra inferior con lo que cada rol abre a diario y «Menú»                                 |
| Instalar             | No se podía                                           | Icono en la pantalla de inicio; se abre sin barras del navegador y en la última subcuenta |
| Listas               | Tabla que se arrastra de lado                         | Una ficha por fila, con cada dato etiquetado; en ordenador sigue la tabla                 |
| Agendas              | Columnas por closer, de lado                          | Citas del día una debajo de otra; tocar abre la cita                                      |
| Ventanas             | Caja centrada, a veces más alta que la pantalla       | Suben desde abajo, a todo el ancho y con desplazamiento propio                            |
| Pestañas y filtros   | Dos o tres filas                                      | Una fila que se desliza, con la activa a la vista                                         |
| Asistente            | Botón flotante que tapaba cifras                      | En la cabecera                                                                            |
| Escribir             | El iPhone hacía zoom al tocar un campo                | Sin zoom                                                                                  |
| Filtros de Contactos | Se abrían al pasar el ratón: imposible en un teléfono | Se abren al tocar                                                                         |

## Cómo está hecho

- **Barra por rol:** `lib/nav-movil.ts`. Son entradas del menú de siempre, filtradas con los mismos permisos; el menú no cambia.
- **Fichas:** `TablaLista` (`components/ui/tabla-movil.tsx`) y `<Table lista>`. El aspecto está en `app/globals.css`, `[data-movil]`.
- **Tablas de cifras** (cuenta de resultados, cohortes, proyección): siguen siendo tabla porque se leen comparando
  columnas; en cohortes y proyección la primera queda fija.
- **Instalable:** `app/manifest.ts`. No hay modo sin conexión: los datos siempre son los del momento.

## Estilos que no llegaban a producción

Vercel reutilizaba la caché de webpack y publicaba el CSS de una compilación anterior: las clases nuevas no existían.
`prebuild` borra esa caché. Coste: la compilación no aprovecha lo ya compilado (unos 100 s de compilación en local).

## Otros arreglos

- El enlace a una cita desde la línea de tiempo del contacto abre esa cita.
- Contratos lee todos los contratos y contactos, no solo los primeros 1.000.
- Ficha del alumno: primero recorrido, pagos y feedback; el seguimiento, solo si tiene datos.
