// EN PALABRAS: el registro guarda códigos internos (`reschedule_in`, `sale`); dirección tiene que poder leerlo sin
// saber programar. Lo que no esté aquí sale con su código en claro, nunca se esconde.

const COSAS: Record<string, string> = {
  sale: 'Venta',
  collection: 'Cobro',
  refund: 'Devolución',
  appointment: 'Agenda',
  contact: 'Contacto',
  contact_attribution: 'Origen del contacto',
  commission: 'Comisión',
  commission_batch: 'Liquidación',
  commission_invoice: 'Factura de comisiones',
  contract: 'Contrato',
  user: 'Usuario',
  tenant: 'Empresa',
  tenant_email_settings: 'Correos',
  platform_setting: 'Conexión',
  sale_expected_installment: 'Cuota',
  student_journey_step: 'Camino del alumno',
  collaborator_profile: 'Colaborador',
  ver_como: 'Ver como otra persona',
}

const HECHOS: Record<string, string> = {
  create: 'Creado',
  update: 'Cambiado',
  delete: 'Borrado',
  approve: 'Aprobado',
  cancel: 'Cancelado',
  refund: 'Devuelto',
  reschedule: 'Cambiado de fecha',
  reschedule_in: 'Nueva fecha tras reagendar',
  reschedule_out: 'Reagendado',
  merge_duplicates: 'Duplicados unidos',
  guardar: 'Guardado',
  salir: 'Terminado',
  entrar: 'Empezado',
  link_collection: 'Cobro asignado',
  vincular_cobro_stripe: 'Cobro de Stripe asignado',
  setter_backfill: 'Setter asignado',
  commission_liquidated: 'Liquidada',
  liquidate_batch: 'Liquidada',
  approve_commission_invoice: 'Aprobada',
  collection_marked_commissionable: 'Marcado para comisión',
  collection_marked_commissionable_bulk: 'Marcado para comisión',
  attach_external_signed_contract: 'Firmado adjuntado',
  student_journey_step: 'Alumno avanzado de paso',
  student_journey_step_reordered: 'Pasos reordenados',
  collaborator_attribution: 'Colaborador asignado',
  collaborator_attribution_override: 'Colaborador corregido a mano',
  collaborator_attribution_removed_by_owner: 'Colaborador quitado',
  asistencia_restaurada: 'Asistencia recuperada',
  asistencia_por_evidencia: 'Asistencia marcada',
  asistencia_confirmada_por_evidencia: 'Asistencia confirmada',
}

const enClaro = (codigo: string) => {
  const t = codigo.replaceAll('_', ' ').trim()
  return t ? t[0].toUpperCase() + t.slice(1) : '—'
}

export const cosaAuditada = (tipo: string) => COSAS[tipo] ?? enClaro(tipo)
export const hechoAuditado = (accion: string) => HECHOS[accion] ?? enClaro(accion)
export const campoAuditado = enClaro

/** Valor de un campo tal como lo leería una persona. */
export function valorAuditado(v: unknown): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'boolean') return v ? 'Sí' : 'No'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
