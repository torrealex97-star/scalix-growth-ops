# Diseño de la app: la guía que manda

Fuente única. Si otro documento o una skill dice otra cosa, gana este. Cada regla sale de una decisión del dueño o de un
fallo que ya ocurrió. **Cuando el dueño corrija algo visual, se añade aquí en el mismo PR.**

## 1. Antes de tocar una pantalla

1. **Quién la usa y qué decide con ella.** Punto de partida: `docs/superpowers/informes/roles.md` y los SOPs. Sin
   documento, «sin evidencia» y se pregunta.
2. **Una pantalla responde a una pregunta.** Se escribe como subtítulo: «¿Cuánto ha entrado, de quién y por dónde?».
3. **Imagen de antes y de después**, en ordenador y móvil, con datos inventados. Van a `docs/superpowers/cambios/`.
4. Se repasa con cada rol que entra en ella.

## 2. Decisiones del dueño

| Regla                                                                                                                    | Motivo                                              |
| ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| El menú y el inicio conservan diseño, nombres, iconos y entradas                                                         | La versión plana «pierde mucho visualmente»         |
| Fondo negro neutro, sin tinte azul. Tecnológico y premium: Stripe, Mercury, Apple, iOS                                   | «Ese fondo azul no me gusta»                        |
| Un solo azul, el de marca. Ámbar y rojo solo avisan. Verde solo es cobrado o terminado                                   | Demasiados colores «no se ven premium»              |
| Nada de montones de cajas negras con números: gráfica con personalidad que responda a algo                               | «No es lo mejor a nivel de UX/UI»                   |
| Listas de personas en tabla como Contactos, no en tarjetas grandes                                                       | Las tarjetas salían «raras» y muy grandes           |
| La fila entera se pulsa y abre la ficha con todo                                                                         | «Que pueda hacer clic y entrar en sus fichas»       |
| Pocos botones: varias opciones van en un desplegable                                                                     | «En vez de tener tantos botones»                    |
| Nada se publica en redes sin que alguien lo apruebe o lo active a propósito                                              | Conectar una cuenta no es permiso para publicar     |
| Lo pendiente de decidir se revisa y se marca en su pantalla, no por chat ni en un Excel                                  | «Ya ahí en morosos poder marcar las opciones»       |
| En el móvil, tan cómodo como una app instalada                                                                           | Petición de diciembre de 2026                       |
| Un solo filtro por pestaña, arriba, y rige todo lo que hay debajo                                                        | «Debe haber uno que rige toda la pestaña»           |
| Rediseñar no es quitar: se repasa la lista de métricas de antes contra la de después                                     | «Es mejorar diseño, no quitar métricas»             |
| El % entre dos etapas sale de dividir las dos cifras que se ven. Otra base se escribe al lado                            | «17 no es el 47 % de 138»                           |
| Cada puesto ve su panel; lo de más se añade a la persona en Usuarios. Nada del equipo ni de campañas a quien no lo lleva | «Hay cosas de más que lo que hacen es confundirlos» |
| Setter, closer y colaboradora tienen Ventas, Cobros y Reservas, solo con sus leads. Se recorta el dato, no la pantalla   | «Todo lo que ven, solo de sus leads asignados»      |
| Sin funciones nuevas salvo las que él pida                                                                               | Que lo que hay funcione como lo mejor del mercado   |
| La IA no inventa: cada afirmación lleva de dónde sale                                                                    | Análisis de chats, formularios y llamadas           |
| El inicio de un setter es solo suyo: sus agendas, asistencia, ventas y comisión, con nombres                             | «No está claro cuántas están asignadas a ella»      |

## 3. Color, letra y superficie

- Todo por tokens de `app/globals.css`; nunca un hex. `--ok`, `--aviso` y `--mal` para estados.
- Botón principal blanco sobre negro (`primary`). El azul queda para enlaces, foco, selección y datos.
- Tarjeta: `dashboard-card`. Se despega del fondo por luz, no por color. El cristal, solo en lo que flota.
- Geist. Cifras tabulares, alineadas a la derecha en tablas. Euros sin `,00` cuando es resumen (`sinDecimales`).
- El color nunca es la única pista: siempre va con texto.

## 4. Qué pieza usar

| Para                                  | Pieza                                                                                                                      |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Lista de personas, ventas o casos     | `Tabla`, `FilaFicha`, `Persona`, `Estado`, `MenuFila` de `components/cobros/tabla.tsx`                                     |
| Lista con columnas propias            | `TablaLista` (`components/ui/tabla-movil.tsx`) o `<Table lista>`                                                           |
| Cifras que se comparan entre columnas | `<table data-fija>`: en el móvil se desliza con la primera columna fija                                                    |
| Filtro por estado con recuento        | `Chips`                                                                                                                    |
| Periodo                               | `PeriodFilterBar`                                                                                                          |
| Pestañas de sección                   | `RouteTabs`; dentro de una pantalla, `Tabs`                                                                                |
| Acciones secundarias de una fila      | `MenuFila` (tres puntos); la principal, a la vista                                                                         |
| Crear o editar algo corto             | `Dialog`. Ver el detalle sin perder la lista: `Sheet`                                                                      |
| Menú o filtro que se abre             | `Popover` o `Select`; nunca al pasar el ratón                                                                              |
| Gráfica                               | Recharts con `hsl(var(--brand-500) / alfa)`; anillos de 5 porciones como mucho. Globo: `Globo`; se prueba pasando el ratón |

**Configurar algo con varias piezas** (Tracking y atribución es el ejemplo): se enseña cómo encajan, no una lista de
formularios. Arriba, una frase con el estado y **un único botón** con el siguiente paso. Cada pieza se pulsa y se ajusta en
un panel lateral (`Sheet`) sin salir. Un estado neutro («Sin conectar», «Opcional») va en gris bajo el nombre; la etiqueta
con punto se reserva para lo que está en marcha o avisa. Encender o apagar es un `Switch`, que guarda al tocarlo.

## 5. Móvil

- **Barra inferior** (`components/os/BarraMovil.tsx`): cuatro accesos por rol y «Menú». Se configuran en
  `lib/nav-movil.ts`; solo entradas del menú y solo si ese rol ya las ve.
- **Nada se desplaza de lado** salvo pestañas, chips y tablas de cifras. Una lista se ve como fichas: título arriba,
  datos etiquetados en dos columnas y acciones arriba a la derecha.
- **Pestañas y chips en una fila** que se desliza (`sin-barra`), con la activa a la vista.
- **Ventanas desde abajo**, a todo el ancho, con los botones cerca del pulgar. Ya lo hace `Dialog`.
- **Nada flota encima del contenido.** El asistente va en la cabecera; los avisos salen por encima de la barra.
- **Un solo margen lateral**, el de `<main>`.
- **Tocar con el dedo:** 40 px de alto como mínimo en lo que se pulsa. Campos de 16 px para que el iPhone no haga zoom.
- **Zonas seguras:** lo fijo arriba o abajo suma `env(safe-area-inset-*)`. Altura con `dvh`, no con `vh`.
- **Sin ratón:** lo que solo aparece con `hover` no existe.
- El arreglo del móvil no cambia el ordenador: `max-sm:` (hasta 639 px); la barra y la cabecera, `max-lg:`.

- Lo que en ordenador vive en la cabecera de la tabla (ordenar, seleccionar todo) necesita su control fuera en móvil: la
  cabecera se oculta.

## 6. Textos

- Castellano llano y corto. Sin jerga ni siglas sueltas: «Primer resultado», no «TTFV».
- **Vacío:** qué es, por qué está vacío y un botón con el primer paso.
- **Lo que se pide y falla en segundo plano** se dice en la misma pantalla, con el motivo. Que deje de girar no basta.
- **Error:** qué ha pasado y qué hacer, con «Reintentar». Nunca el mensaje técnico, y nunca disfrazado de vacío ni de 0.
- Los botones dicen lo que hacen: «Registrar cobro», no «Aceptar».

## 7. Lista de comprobación

- [ ] 390 px y 1.440 px: nada cortado, tapado ni desbordado.
- [ ] Tocado de verdad: menú, filtros, ventana, fila y botón principal.
- [ ] Con datos, vacía, cargando y con error.
- [ ] Con cada rol que la usa.
- [ ] Un azul; ámbar, rojo y verde solo con su significado.
- [ ] Ficha con antes y después en `docs/superpowers/cambios/` y, si hay regla nueva, este documento.
- [ ] Una herramienta de contenido acaba en una pieza del tablero. Si solo da una nota o un texto para copiar, está a medias.
