# Conectar otra app

Pedido: «debe ser para todos los tenant […] esa posibilidad de conectar por api o mcp a otra app».

![Escritorio](img/2026-12-conectar-app-escritorio.png)

![Móvil](img/2026-12-conectar-app-movil.png)

| Qué                         | Antes                      | Ahora                                                                 |
| --------------------------- | -------------------------- | --------------------------------------------------------------------- |
| Dar o quitar acceso en otra | A mano, mirando dos sitios | La otra app lee el estado de cada cliente con su propia clave         |
| Quién puede conectar        | Nadie                      | Quien administra la subcuenta, en Configuración → Conectar otra app   |
| Quitar una conexión         | —                          | «Desconectar»: la clave deja de valer al momento, sin tocar las demás |

Contrato de la API y del MCP: `docs/mcp-server.md`, «Conectar otra app».
