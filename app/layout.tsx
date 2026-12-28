import type { Metadata, Viewport } from 'next'
import { Geist } from 'next/font/google'
import { Toaster } from 'sonner'
import { WebVitalsReporter } from '@/components/observability/WebVitalsReporter'
import './globals.css'

const geist = Geist({ subsets: ['latin'], variable: '--font-sans', display: 'swap' })

export const metadata: Metadata = {
  title: 'GrowthOps',
  description: 'Operating system de negocio GrowthOps',
  metadataBase: new URL('https://app.scalixsystems.com/'),
  robots: 'noindex, nofollow',
  appleWebApp: { capable: true, title: 'GrowthOps', statusBarStyle: 'black-translucent' },
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icono-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icono-512.png', sizes: '512x512', type: 'image/png' },
    ],
    shortcut: '/favicon.ico',
    apple: { url: '/icono-180.png', sizes: '180x180', type: 'image/png' },
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // La app ocupa también la zona de la muesca; las barras fijas dejan su margen con env(safe-area-inset-*).
  viewportFit: 'cover',
  themeColor: 'hsl(0 0% 4%)',
}

// Aplica el tema guardado (oscuro por defecto) antes de pintar, para evitar el flash.
const themeScript = `(function(){try{var t=localStorage.getItem('growth-ops-theme')||'dark';document.documentElement.classList.toggle('dark',t!=='light');document.documentElement.dataset.theme='os';}catch(e){document.documentElement.classList.add('dark');}})();`

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" className={geist.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="bg-background text-foreground antialiased">
        <WebVitalsReporter />
        {/* Sonner: ~80 pantallas llaman a toast() pero nadie lo había montado — los avisos
            (incluidos los de error de la vista de Colaboradores) se tragaban en silencio. */}
        <Toaster
          position="bottom-right"
          richColors
          closeButton
          mobileOffset={{ bottom: 'calc(4.5rem + env(safe-area-inset-bottom))' }}
        />
        {children}
      </body>
    </html>
  )
}
