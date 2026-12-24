# Bloque 0 — Medición de partida

Fecha: 2026-12-24.

| Comprobación                                                                   | Resultado                                                                                           | Evidencia |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- | --------- |
| Formato, lint, tipos, tests y métricas (`npm run quality`) antes de tocar nada | Correcto                                                                                            | TESTED    |
| `npm run build`                                                                | Correcto. Terminó con parte de los cambios ya en disco: no es una medida limpia del antes           | TESTED    |
| Tests tras los cambios (C-01 a C-20)                                           | 3.800 correctos, 0 fallos; lint, tipos y formato, correctos                                         | TESTED    |
| Prueba en navegador de las altas, la venta y las campañas                      | Se ejecuta en el PR, contra la subcuenta de pruebas. El resultado vigente es el de su último commit | TESTED    |
| Tarjeta de la agenda                                                           | 19 usos correctos en navegador, con datos simulados                                                 | TESTED    |
| Todo lo anterior en producción                                                 | Sin publicar. Solo están aplicadas las dos migraciones de C-11 y C-14                               | —         |
| Último CI de otras ramas                                                       | Correcto el 2026-12-23                                                                              | INSPECTED |

## Copia de seguridad nocturna: ninguna correcta en el historial

- GitHub no lista **ninguna** ejecución correcta. Las 30 últimas, del 2026-11-23 al 2026-12-23, han fallado.
- La última se paró en «Comprobar secretos»: faltan `BACKUP_DATABASE_URL` y `BACKUP_PASSPHRASE`. Los pone el dueño.
- Corrige lo dicho antes (que fallaba desde el 20 de diciembre): viene de más atrás.
- No se ha comprobado si Supabase hace copias por su cuenta.

## Radar de contenido parado: límite de gasto del proveedor

- 18 ejecuciones con error desde el 2026-11-28, por agotar el límite mensual de Apify. La última correcta fue el 2026-12-05.
- No es un fallo de código. Se arregla subiendo el límite o el plan, o bajando la frecuencia. Afecta a contenido y
  marketing: el radar enseña referencias viejas. En el bloque 3 se decidirá cómo avisarlo en pantalla.
