import type { Config } from 'tailwindcss'

const config: Config = {
  darkMode: 'class',
  content: [
    './pages/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
    './app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      // REQ-UX-03 (deuda R4): la app tenía cientos de usos de text-[10px]/text-[11px] sin token.
      // text-3xs (10px) y text-2xs (11px) los sustituyen con PARIDAD EXACTA: solo font-size, sin
      // line-height propio (igual que el arbitrario que reemplazan, cuya line-height heredaba).
      fontSize: {
        '3xs': '10px',
        '2xs': '11px',
      },
      colors: {
        // Color de marca — respaldado por variables CSS (ver app/globals.css) en vez de hex fijo,
        // para que el acento cambie por tenant en runtime (Fase 10: branding, sin rebuild) vía el
        // atributo `data-accent` que pone app/[tenant]/layout.tsx según tenants.settings.branding.
        // Default (sin data-accent, o data-accent="brand"): azul eléctrico. WDC usa data-accent="pink".
        brand: {
          50: 'hsl(var(--brand-50) / <alpha-value>)',
          100: 'hsl(var(--brand-100) / <alpha-value>)',
          200: 'hsl(var(--brand-200) / <alpha-value>)',
          300: 'hsl(var(--brand-300) / <alpha-value>)',
          400: 'hsl(var(--brand-400) / <alpha-value>)',
          500: 'hsl(var(--brand-500) / <alpha-value>)', // primario
          600: 'hsl(var(--brand-600) / <alpha-value>)',
          700: 'hsl(var(--brand-700) / <alpha-value>)',
          800: 'hsl(var(--brand-800) / <alpha-value>)',
          900: 'hsl(var(--brand-900) / <alpha-value>)',
          950: 'hsl(var(--brand-950) / <alpha-value>)',
        },
        // Paleta categórica (identidad de una serie o de una familia de métricas). Ver app/globals.css.
        serie: {
          1: 'hsl(var(--serie-1) / <alpha-value>)',
          2: 'hsl(var(--serie-2) / <alpha-value>)',
          3: 'hsl(var(--serie-3) / <alpha-value>)',
          4: 'hsl(var(--serie-4) / <alpha-value>)',
          5: 'hsl(var(--serie-5) / <alpha-value>)',
          6: 'hsl(var(--serie-6) / <alpha-value>)',
        },
        // Estado: los tonos de texto salen de un token por tema.
        emerald: {
          300: 'hsl(var(--ok) / <alpha-value>)',
          400: 'hsl(var(--ok) / <alpha-value>)',
          500: 'hsl(var(--ok) / <alpha-value>)',
        },
        green: {
          300: 'hsl(var(--ok) / <alpha-value>)',
          400: 'hsl(var(--ok) / <alpha-value>)',
          500: 'hsl(var(--ok) / <alpha-value>)',
        },
        amber: {
          300: 'hsl(var(--aviso) / <alpha-value>)',
          400: 'hsl(var(--aviso) / <alpha-value>)',
          500: 'hsl(var(--aviso) / <alpha-value>)',
        },
        red: {
          300: 'hsl(var(--mal) / <alpha-value>)',
          400: 'hsl(var(--mal) / <alpha-value>)',
          500: 'hsl(var(--mal) / <alpha-value>)',
        },
        pink: {
          primary: '#C9477A',
          light: '#E8729A',
          dark: '#A33660',
          muted: '#C9477A33',
        },
        // shadcn/ui CSS-variable colors (for /evergreen routes).
        // Formato con <alpha-value> para permitir modificadores de opacidad (bg-card/50, etc.).
        border: 'hsl(var(--border) / <alpha-value>)',
        input: 'hsl(var(--input) / <alpha-value>)',
        ring: 'hsl(var(--ring) / <alpha-value>)',
        background: 'hsl(var(--background) / <alpha-value>)',
        foreground: 'hsl(var(--foreground) / <alpha-value>)',
        primary: {
          DEFAULT: 'hsl(var(--primary) / <alpha-value>)',
          foreground: 'hsl(var(--primary-foreground) / <alpha-value>)',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary) / <alpha-value>)',
          foreground: 'hsl(var(--secondary-foreground) / <alpha-value>)',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive) / <alpha-value>)',
          foreground: 'hsl(var(--destructive-foreground) / <alpha-value>)',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted) / <alpha-value>)',
          foreground: 'hsl(var(--muted-foreground) / <alpha-value>)',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent) / <alpha-value>)',
          foreground: 'hsl(var(--accent-foreground) / <alpha-value>)',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover) / <alpha-value>)',
          foreground: 'hsl(var(--popover-foreground) / <alpha-value>)',
        },
        card: {
          DEFAULT: 'hsl(var(--card) / <alpha-value>)',
          foreground: 'hsl(var(--card-foreground) / <alpha-value>)',
        },
      },
      borderRadius: {
        // Botones y campos, 8 px; bloques, 12 px; tarjetas y ventanas, 14 px.
        '2xl': 'calc(var(--radius) + 6px)',
        xl: 'calc(var(--radius) + 4px)',
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
      backgroundImage: {
        'gradient-radial': 'radial-gradient(var(--tw-gradient-stops))',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      keyframes: {
        'accordion-down': {
          from: { height: '0' },
          to: { height: 'var(--radix-accordion-content-height)' },
        },
        'accordion-up': {
          from: { height: 'var(--radix-accordion-content-height)' },
          to: { height: '0' },
        },
      },
      animation: {
        'accordion-down': 'accordion-down 0.2s ease-out',
        'accordion-up': 'accordion-up 0.2s ease-out',
      },
    },
  },
  plugins: [require('tailwindcss-animate')],
}
export default config
