// Quién edita, anota y lee respuestas de un contacto. La ruta exige ADEMÁS que la persona pueda ver ese
// contacto concreto (se lee con su sesión, así que decide la base de datos).
const EQUIPO_CRM = [
  'admin',
  'director',
  'manager',
  'setter',
  'closer',
  'triager',
  'cold_caller',
  'cold_calling_manager',
]

/** La colaboradora solo lee; producto, marketing y finanzas no trabajan contactos desde el CRM. */
export const puedeEditarContacto = (rol: string | null | undefined) => !!rol && EQUIPO_CRM.includes(rol)

/** Atienden al contacto sin gestionar formularios: leen SUS respuestas, no el módulo. */
export const ROLES_LEEN_RESPUESTAS_CONTACTO = ['setter', 'closer', 'triager', 'cold_caller']

/** Los mismos que la política `conversation_messages_select_roles`. Al resto no se le pinta «Mensajes: 0». */
export const puedeVerMensajes = (rol: string | null | undefined) =>
  !!rol && ['admin', 'director', 'manager', 'marketing', 'setter', 'closer', 'cold_caller'].includes(rol)
