import { LayoutSeccion } from '@/components/video/SeccionVideo'

// Mismo patrón que Instagram: una sección, varias pestañas con URL propia.
const TABS = [
  { label: 'Rendimiento', href: '/videos-cortos', match: '/videos-cortos', exact: true },
  { label: 'Mi estilo', href: '/videos-cortos/estilo', match: '/videos-cortos/estilo' },
  { label: 'Shorts en YouTube', href: '/videos-cortos/youtube', match: '/videos-cortos/youtube' },
  { label: 'Probar hooks', href: '/videos-cortos/hooks', match: '/videos-cortos/hooks' },
]

export default function VideosCortosLayout({ children }: { children: React.ReactNode }) {
  return <LayoutSeccion tabs={TABS}>{children}</LayoutSeccion>
}
