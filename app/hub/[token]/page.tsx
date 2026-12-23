import type { Metadata } from 'next'
import { HubAlumnoPublico } from '@/components/students/HubAlumnoPublico'

export const metadata: Metadata = {
  title: 'Tus recursos',
  description: 'Recursos privados de tu formación.',
  robots: { index: false, follow: false, nocache: true },
  referrer: 'no-referrer',
}

export default async function HubAlumnoPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  return <HubAlumnoPublico token={token} />
}
