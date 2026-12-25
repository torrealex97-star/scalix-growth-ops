import type { MetadataRoute } from 'next'

// Hace que la app se pueda instalar en la pantalla de inicio del teléfono y se abra sin barras del navegador.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'GrowthOps',
    short_name: 'GrowthOps',
    lang: 'es',
    // «app=1» abre directamente la última subcuenta usada en ese teléfono.
    start_url: '/?app=1',
    scope: '/',
    display: 'standalone',
    background_color: 'hsl(0 0% 4%)',
    theme_color: 'hsl(0 0% 4%)',
    icons: [
      { src: '/icono-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icono-512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icono-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  }
}
