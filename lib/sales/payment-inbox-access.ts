/** Reading the tenant inbox does not grant permission to register a payment. La setter no registra pagos; el closer recibe solo los de sus contactos. */
export function canViewPaymentInbox(role: string | null | undefined, isSuperAdmin = false): boolean {
  return isSuperAdmin || ['admin', 'director', 'closer'].includes(role ?? '')
}
