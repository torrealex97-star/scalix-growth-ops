import { LayoutSeccion } from '@/components/video/SeccionVideo'

// Mismo patrón que Instagram y Vídeos cortos.
const TABS = [
  { label: 'Rendimiento', href: '/long-form', match: '/long-form', exact: true },
  { label: 'Título y miniatura', href: '/long-form/titulos', match: '/long-form/titulos' },
  { label: 'Probar hooks', href: '/long-form/hooks', match: '/long-form/hooks' },
]

export default function LongFormLayout({ children }: { children: React.ReactNode }) {
  return <LayoutSeccion tabs={TABS}>{children}</LayoutSeccion>
}
