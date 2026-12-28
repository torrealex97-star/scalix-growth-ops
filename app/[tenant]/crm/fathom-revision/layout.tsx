import { redirect } from 'next/navigation'
import { requireTenant } from '@/lib/auth/requireTenant'
import { accesoRevisionFathom } from '@/lib/auth/fathom-revision'

// Guarda en servidor de la cola de llamadas sin atribuir. La página cliente sigue igual, pero la
// URL directa solo se abre a admin, dirección y superadmin: al resto se le redirige a Agendas.
export default async function FathomRevisionLayout({
  children,
  params,
}: {
  children: React.ReactNode
  params: Promise<{ tenant: string }>
}) {
  const { tenant } = await params
  const session = await requireTenant(tenant)
  if ('error' in session) redirect(`/${tenant}/crm/agendas`)
  const acceso = await accesoRevisionFathom(session)
  if (acceso !== 'permitido') redirect(`/${tenant}/crm/agendas`)
  return children
}
