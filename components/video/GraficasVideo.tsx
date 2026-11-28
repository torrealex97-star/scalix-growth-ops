'use client'

// Gráficas de las secciones de vídeo, con el MISMO estilo que las de Instagram (ChartCard, ejes, tooltip y
// tokens de marca; nunca hex). Reglas (skill data-visualization-pro): barras con eje en cero, una línea de
// referencia en vez de doble eje, el color nunca va solo (etiquetas y % en la leyenda) y cada gráfica dice
// su conclusión en una frase.

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  Legend,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts'
import { formatNumber } from '@/lib/utils'
import { mediana } from '@/lib/social/reel-style'
import type { RevisionVideo } from '@/lib/youtube/long-form'

const EJE = 'hsl(var(--muted-foreground))'
const REJILLA = 'hsl(var(--border))'
const TOOLTIP = {
  background: 'hsl(var(--popover))',
  border: '1px solid hsl(var(--border))',
  borderRadius: 8,
  fontSize: 12,
}
const compacto = (n: number) => formatNumber(n, { notation: 'compact', maximumFractionDigits: 1 })
/** Recorta por palabra, nunca a media palabra. */
const corto = (t: string, n = 60) => (t.length <= n ? t : `${t.slice(0, n).replace(/\s+\S*$/, '')}…`)
const veces = (x: number) => `${formatNumber(x, { maximumFractionDigits: 1 })}×`

export function ChartCard({
  titulo,
  conclusion,
  alto = 240,
  children,
}: {
  titulo: string
  /** La frase que responde «¿y qué?» — se lee antes que la gráfica. */
  conclusion?: string
  alto?: number
  children: React.ReactElement
}) {
  return (
    <figure className="dashboard-card bg-card/50 p-4" role="img" aria-label={`${titulo}. ${conclusion ?? ''}`}>
      <figcaption>
        <h3 className="text-sm font-semibold text-foreground">{titulo}</h3>
        {conclusion && <p className="mt-0.5 text-xs text-muted-foreground">{conclusion}</p>}
      </figcaption>
      <div className="mt-3">
        <ResponsiveContainer width="100%" height={alto}>
          {children}
        </ResponsiveContainer>
      </div>
    </figure>
  )
}

// ── Vídeos cortos ────────────────────────────────────────────────────────────

export type PuntoCorto = { etiqueta: string; titulo: string; ig: number; yt: number; nota: number | null }

/** Views por vídeo, en orden de publicación, apiladas Instagram + YouTube Shorts. */
export function GraficaViewsCortos({ puntos, soloYoutube }: { puntos: PuntoCorto[]; soloYoutube?: boolean }) {
  if (puntos.length < 2) return null
  const mejor = [...puntos].sort((a, b) => b.ig + b.yt - (a.ig + a.yt))[0]
  const totalYt = puntos.reduce((s, p) => s + p.yt, 0)
  const total = puntos.reduce((s, p) => s + p.ig + p.yt, 0)
  return (
    <ChartCard
      titulo={`Views de tus últimos ${puntos.length} ${soloYoutube ? 'Shorts' : 'vídeos'}`}
      conclusion={`El que más: «${corto(mejor.titulo)}» con ${compacto(mejor.ig + mejor.yt)} views.${
        totalYt && !soloYoutube
          ? ` YouTube Shorts aporta el ${formatNumber(Math.round((totalYt / total) * 100))}% de las views.`
          : ''
      }`}
    >
      <BarChart data={puntos} margin={{ left: 0, right: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={REJILLA} vertical={false} />
        <XAxis dataKey="etiqueta" stroke={EJE} fontSize={11} tickLine={false} />
        <YAxis stroke={EJE} fontSize={11} width={44} tickFormatter={compacto} />
        <Tooltip
          contentStyle={TOOLTIP}
          cursor={{ fill: 'hsl(var(--muted) / 0.4)' }}
          labelFormatter={(_, p) => String((p?.[0]?.payload as PuntoCorto | undefined)?.titulo ?? '')}
          formatter={(v, n) => [compacto(Number(v ?? 0)), String(n)]}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} itemSorter={null} />
        {!soloYoutube && <Bar dataKey="ig" name="Instagram" stackId="v" fill="hsl(var(--brand-500))" />}
        <Bar dataKey="yt" name="YouTube Shorts" stackId="v" fill="hsl(var(--brand-300))" radius={[3, 3, 0, 0]} />
      </BarChart>
    </ChartCard>
  )
}

/**
 * Nota del hook frente a views. Con ≥2 vídeos a cada lado de 55 (umbral «trabajable» del hookscore) se
 * compara la mediana de views de cada grupo: es una correlación en TUS datos, no una causa.
 */
export function GraficaHookViews({ puntos }: { puntos: PuntoCorto[] }) {
  const conNota = puntos.filter((p): p is PuntoCorto & { nota: number } => p.nota != null)
  if (conNota.length < 3)
    return (
      <div className="dashboard-card flex flex-col justify-center bg-card/50 p-4 text-sm">
        <h3 className="font-semibold text-foreground">¿Rinden más los hooks con más nota?</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Analiza al menos 3 vídeos para ver esta gráfica ({conNota.length} de 3).
        </p>
      </div>
    )
  const altos = conNota.filter((p) => p.nota >= 55).map((p) => p.ig + p.yt)
  const bajos = conNota.filter((p) => p.nota < 55).map((p) => p.ig + p.yt)
  const conclusion =
    altos.length >= 2 && bajos.length >= 2
      ? `Mediana de views con hook ≥55: ${compacto(mediana(altos))}; con hook <55: ${compacto(mediana(bajos))}. Correlación en tus datos, no causa.`
      : 'Aún no hay suficientes vídeos a cada lado del 55 para comparar: sigue analizando.'
  const datos = conNota.map((p) => ({ ...p, views: p.ig + p.yt }))
  return (
    <ChartCard titulo="¿Rinden más los hooks con más nota?" conclusion={conclusion}>
      <ScatterChart margin={{ left: 0, right: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={REJILLA} />
        <XAxis
          type="number"
          dataKey="nota"
          name="Nota del hook"
          domain={[0, 100]}
          stroke={EJE}
          fontSize={11}
          label={{ value: 'Nota del hook', position: 'insideBottom', offset: -2, fill: EJE, fontSize: 11 }}
        />
        <YAxis
          type="number"
          dataKey="views"
          name="Views"
          stroke={EJE}
          fontSize={11}
          width={44}
          tickFormatter={compacto}
        />
        <ZAxis range={[70, 70]} />
        <ReferenceLine
          x={55}
          stroke={EJE}
          strokeDasharray="4 4"
          label={{ value: '55 trabajable', fill: EJE, fontSize: 10, position: 'top' }}
        />
        <Tooltip
          contentStyle={TOOLTIP}
          cursor={{ strokeDasharray: '3 3' }}
          formatter={(v, n) => [n === 'Views' ? compacto(Number(v ?? 0)) : String(v ?? ''), String(n)]}
        />
        <Scatter data={datos} name="Vídeos" fill="hsl(var(--brand-500) / 0.85)" />
      </ScatterChart>
    </ChartCard>
  )
}

// ── Long form ────────────────────────────────────────────────────────────────

export type PuntoLargo = { etiqueta: string; titulo: string; views: number; multiplo: number | null }

/** Views por vídeo con la mediana del canal como referencia; los ≥2× llevan su múltiplo encima. */
export function GraficaViewsLargos({ puntos, medianaCanal }: { puntos: PuntoLargo[]; medianaCanal: number | null }) {
  if (puntos.length < 2) return null
  const encima = puntos.filter((p) => (p.multiplo ?? 0) >= 2).length
  return (
    <ChartCard
      titulo="Views por vídeo frente a tu mediana"
      conclusion={
        medianaCanal == null
          ? 'Con menos de 4 vídeos no hay mediana fiable: aún no se marca ningún vídeo como destacado.'
          : encima
            ? `${encima} vídeo(s) superan el doble de tu mediana (${compacto(medianaCanal)}): estúdialos primero.`
            : `Ningún vídeo dobla tu mediana (${compacto(medianaCanal)}) en las últimas subidas.`
      }
    >
      <BarChart data={puntos} margin={{ left: 0, right: 64, top: 16 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={REJILLA} vertical={false} />
        <XAxis dataKey="etiqueta" stroke={EJE} fontSize={11} tickLine={false} />
        <YAxis stroke={EJE} fontSize={11} width={44} tickFormatter={compacto} />
        <Tooltip
          contentStyle={TOOLTIP}
          cursor={{ fill: 'hsl(var(--muted) / 0.4)' }}
          labelFormatter={(_, p) => String((p?.[0]?.payload as PuntoLargo | undefined)?.titulo ?? '')}
          formatter={(v) => [compacto(Number(v ?? 0)), 'Views']}
        />
        {medianaCanal != null && (
          <ReferenceLine
            y={medianaCanal}
            stroke={EJE}
            strokeDasharray="4 4"
            label={{ value: 'tu mediana', fill: EJE, fontSize: 10, position: 'right' }}
          />
        )}
        <Bar dataKey="views" name="Views" radius={[3, 3, 0, 0]}>
          {puntos.map((p) => (
            <Cell
              key={p.etiqueta + p.titulo}
              fill={(p.multiplo ?? 0) >= 2 ? 'hsl(var(--brand-500))' : 'hsl(var(--brand-500) / 0.4)'}
            />
          ))}
          <LabelList
            dataKey="multiplo"
            position="top"
            fontSize={10}
            fill={EJE}
            formatter={(m: unknown) => (typeof m === 'number' && m >= 2 ? veces(m) : '')}
          />
        </Bar>
      </BarChart>
    </ChartCard>
  )
}

const ESTADOS = [
  { clave: 'bien', nombre: 'Bien', fill: 'hsl(var(--brand-500))' },
  { clave: 'mejorable', nombre: 'Mejorable', fill: 'hsl(var(--brand-300))' },
  { clave: 'mal', nombre: 'Arreglar', fill: 'hsl(var(--destructive))' },
] as const

/** Estado del packaging del canal: por cada comprobación, cuántos vídeos están bien / mejorables / mal. */
export function GraficaPackaging({ revisiones }: { revisiones: RevisionVideo[] }) {
  if (!revisiones.length) return null
  const filas = ['titulo', 'descripcion', 'capitulos'].map((clave) => {
    const cs = revisiones.map((r) => r.comprobaciones.find((c) => c.clave === clave)!)
    const fila: Record<string, string | number> = { nombre: cs[0].titulo.replace(' (2 primeras líneas)', '') }
    for (const e of ESTADOS) fila[e.clave] = cs.filter((c) => c.estado === e.clave).length
    return fila
  })
  const peor = [...filas].sort((a, b) => Number(b.mal) - Number(a.mal))[0]
  const total = revisiones.length
  return (
    <ChartCard
      titulo="Estado del packaging del canal"
      alto={180}
      conclusion={
        Number(peor.mal)
          ? `Lo más roto: ${String(peor.nombre).toLowerCase()} (${peor.mal} de ${total} vídeos a arreglar).`
          : `Ningún vídeo con fallos graves en ${total} revisados.`
      }
    >
      <BarChart data={filas} layout="vertical" margin={{ left: 8, right: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke={REJILLA} horizontal={false} />
        <XAxis type="number" stroke={EJE} fontSize={11} allowDecimals={false} domain={[0, total]} />
        <YAxis type="category" dataKey="nombre" stroke={EJE} fontSize={11} width={84} />
        <Tooltip contentStyle={TOOLTIP} cursor={{ fill: 'hsl(var(--muted) / 0.4)' }} />
        <Legend
          wrapperStyle={{ fontSize: 12 }}
          itemSorter={null}
          formatter={(valor: string, entrada) => {
            const k = (entrada as { dataKey?: string }).dataKey
            const n = filas.reduce((s, f) => s + Number(f[k ?? ''] || 0), 0)
            return `${valor} · ${formatNumber(Math.round((n / (total * filas.length)) * 100))}%`
          }}
        />
        {ESTADOS.map((e, i) => (
          <Bar
            key={e.clave}
            dataKey={e.clave}
            name={e.nombre}
            stackId="p"
            fill={e.fill}
            radius={i === ESTADOS.length - 1 ? [0, 3, 3, 0] : undefined}
          >
            <LabelList
              dataKey={e.clave}
              position="center"
              fontSize={10}
              fill="hsl(var(--background))"
              formatter={(n: unknown) => (typeof n === 'number' && n > 0 ? String(n) : '')}
            />
          </Bar>
        ))}
      </BarChart>
    </ChartCard>
  )
}
