import { conexionDeCabecera, leerClientes, sbConexiones } from './servidor'

// Lo que una clave de «Conectar otra app» puede hacer por MCP: leer los estados de acceso de SU subcuenta y nada más.
export const HERRAMIENTA_CLIENTES = {
  name: 'client_access',
  title: 'Estado de acceso de los clientes',
  description:
    'Lista completa de clientes de la subcuenta con su estado: al_dia, impago (con días), reserva, contracargo, devolucion o cancelacion. Sin importes, nombres ni teléfonos.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  annotations: {
    title: 'Estado de acceso de los clientes',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
}

export type RespuestaMcp =
  | { tipo: 'ok'; resultado: unknown }
  | { tipo: 'sin_acceso' }
  | { tipo: 'saludo' }
  | { tipo: 'aceptado' }
  | { tipo: 'no_permitido'; mensaje: string }
  | { tipo: 'fallo'; mensaje: string }

export async function responderConexionApp(
  cabecera: string | null,
  metodo: string,
  params: Record<string, unknown> | undefined,
  sb = sbConexiones()
): Promise<RespuestaMcp> {
  try {
    const conexion = await conexionDeCabecera(sb, cabecera)
    if (!conexion) return { tipo: 'sin_acceso' }
    if (metodo === 'initialize') return { tipo: 'saludo' }
    if (metodo.startsWith('notifications/')) return { tipo: 'aceptado' }
    if (metodo === 'ping') return { tipo: 'ok', resultado: {} }
    if (metodo === 'tools/list') return { tipo: 'ok', resultado: { tools: [HERRAMIENTA_CLIENTES] } }
    if (metodo === 'tools/call' && params?.name === HERRAMIENTA_CLIENTES.name) {
      const datos = await leerClientes(sb, conexion)
      return { tipo: 'ok', resultado: { content: [{ type: 'text', text: JSON.stringify(datos) }] } }
    }
    return { tipo: 'no_permitido', mensaje: `Esta clave solo permite ${HERRAMIENTA_CLIENTES.name}` }
  } catch (error) {
    console.error('[conexiones-app:mcp]', error instanceof Error ? error.message : error)
    return { tipo: 'fallo', mensaje: 'No se pudo leer la lista completa. No cambies ningún acceso con esta respuesta.' }
  }
}
