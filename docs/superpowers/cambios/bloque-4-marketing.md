# Ficha de cambio: Campañas y Colaboradoras

> **Aprobada con imagen y construida el 24-dic-2026.** TESTED con tests y navegador simulado con datos inventados
> (admin, marketing, adscripción y colaboradora; escritorio y móvil). Falta verla en producción.

| Antes                                      | Después                                        |
| ------------------------------------------ | ---------------------------------------------- |
| ![Antes](img/v-12-campanas-antes.png)      | ![Después](img/v-13-campanas-despues.png)      |
| ![Antes](img/v-14-colaboradoras-antes.png) | ![Después](img/v-15-colaboradoras-despues.png) |

## Campañas

- Cada campaña enseña gasto, leads, llamadas asistidas, coste por llamada asistida, ventas, cobrado y cuánto vuelve por
  cada euro. Todo del mismo periodo y con la misma lectura que Atribución.
- Verde desde 2 € por euro, o desde el objetivo de ROAS si lo han puesto; ámbar si al menos se recupera; rojo si no.
- Una campaña que ya no gasta pero trajo llamadas en el periodo aparece como «Sin gasto»: así la tabla suma lo cobrado.
- En las campañas manuales no se sabe qué llamadas trajeron: sale un guion, no un cero, y no entran en las gráficas.
- Siguen el resumen diario y, plegado, el detalle de anuncios (CPM, CPC, CTR, seguidores y Finanzas). Ese detalle usa
  ahora las agendas del periodo, no el contador histórico.
- El límite de la lectura pasa de 100 a 300 campañas: por encima, la pantalla se quedaba sin lo cobrado.

## Colaboradoras

- Quién trae dinero, qué parte es su comisión y dónde se queda la gente. La fila entera abre su ficha.
- El estado se cambia desde el menú ⋯. «Altas por campaña» y «Equipo que recibe comisiones» quedan plegados.
- Los contactos son todos los suyos y las agendas son las del periodo: por eso no se calcula un porcentaje entre ambos.

## Por rol

| Rol                    | Lo que se pregunta                | Qué puede hacer                               |
| ---------------------- | --------------------------------- | --------------------------------------------- |
| Media buyer, marketing | ¿Cuál escalo y cuál corto?        | Sincronizar, crear, editar y ver sus anuncios |
| CEO, growth            | ¿Vuelve el dinero que metemos?    | Todo                                          |
| Adscripción            | ¿Qué campaña trae a mis personas? | Solo mirar                                    |
| Colaboradora           | ¿Está todo a mi nombre?           | Su ficha, sin cambios                         |
