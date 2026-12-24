# Referencias: Twenty, Frappe CRM y Huly

Fecha: 2026-12-24 · INSPECTED: código público de las dos y captura oficial de la ficha de Frappe; no se han usado. Las propuso el dueño. Se usan en el bloque 4.

**Licencia:** Twenty y Frappe son AGPL y Huly es EPL; Twenty tiene además archivos comerciales. Se toman ideas de uso, **nunca código**: obligaría a
abrir el nuestro. La librería de componentes de Twenty es MIT, pero no hace falta: ya tenemos la nuestra.

| Idea                                                                  | Qué tenemos hoy                                  | Para quién                       | Qué proponer en el bloque 4                   |
| --------------------------------------------------------------------- | ------------------------------------------------ | -------------------------------- | --------------------------------------------- |
| Moverse y editar en la tabla con el teclado                           | Contactos y agendas, con ratón                   | Setter, que repasa listas largas | Mejorar la tabla que ya existe                |
| Editar un dato donde se lee, sin formulario                           | Ficha con 8 pestañas y formulario                | Setter y closer                  | Editar en la propia ficha                     |
| Resumen siempre a la vista junto a la actividad                       | «Información» y «Timeline» en pestañas separadas | Closer, antes de llamar          | Datos y actividad juntos; menos pestañas      |
| La misma vista en tabla, tablero o calendario, con los mismos filtros | Agendas y Seguimiento, cada una con sus filtros  | Manager                          | Que el filtro se conserve al cambiar de vista |
| Total por columna del tablero                                         | Sin comprobar                                    | Manager y CEO                    | Comprobarlo antes de proponer                 |
| Volver a la lista en el mismo punto                                   | Sin comprobar                                    | Setter                           | Comprobarlo antes de proponer                 |

## Ficha del contacto: el modelo es Frappe

Es la que ha elegido el dueño, por cómo se ven las comunicaciones.

| Zona     | Frappe                                                                  | La nuestra hoy                                               | Propuesta para el bloque 4                     |
| -------- | ----------------------------------------------------------------------- | ------------------------------------------------------------ | ---------------------------------------------- |
| Arriba   | Persona, responsable, estado y un botón principal                       | Nombre, estado y datos sueltos; sin acciones                 | Responsable, estado y la acción que toca       |
| Centro   | Actividad: correos, llamadas, notas y cambios seguidos; se responde ahí | Se abre en «Información»; la actividad es la segunda pestaña | Abrir en actividad                             |
| Derecha  | Datos siempre visibles y editables, plegados por grupos                 | Dentro de una pestaña: al ver la actividad desaparecen       | Columna fija; en móvil, debajo                 |
| Mensajes | Junto al resto de la actividad                                          | En Conversaciones; no salen en la actividad del contacto     | Verlos ahí, si los datos ya permiten unirlos   |
| Contacto | Botones de llamar y escribir junto al nombre                            | Teléfono y email sin enlace                                  | Los mismos botones que la tarjeta de la agenda |

## Huly: avisos y actividad

INSPECTED: solo su código. El repositorio está congelado y su servicio alojado, cerrado: vale como idea, no como base.

| Idea                                                           | Qué tenemos hoy                      | Bloque |
| -------------------------------------------------------------- | ------------------------------------ | ------ |
| Avisos agrupados por la persona o el asunto, no uno por evento | Lista de avisos en la cabecera       | 2      |
| Marcar todo como leído y archivar                              | Sin comprobar                        | 2      |
| Filtrar la actividad por tipo y elegir el orden                | Línea de tiempo sin filtros          | 4      |
| «Lo mío»: asignado a mí o creado por mí, en un clic            | Filtros por persona en cada pantalla | 4      |

**No copiar:** de Huly, chat interno, documentos, salas de reunión y editor de procesos; de los tres, objetos y campos a medida, páginas configurables y permisos por registro. Son funcionalidad nueva y
alejan la app de lo que vende: un proceso de ventas ya montado.
