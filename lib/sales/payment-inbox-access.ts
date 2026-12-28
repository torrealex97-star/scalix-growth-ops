/** Reading the tenant inbox does not grant permission to register a payment. La setter no la ve: son cobros de todos. */
export function canViewPaymentInbox(role: string | null | undefined, isSuperAdmin = false): boolean {
  return isSuperAdmin || ['admin', 'director', 'closer'].includes(role ?? '')
}
