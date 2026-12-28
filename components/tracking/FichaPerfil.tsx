'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import type { FormularioLeads, PersonaAnonima, PreguntaFormulario } from '@/lib/conversiones/formularios'
import type { OrigenLead } from '@/lib/conversiones/leads'
import { juzgarPersona, juzgarRespuestas } from '@/lib/conversiones/perfil'
import { claveTexto, hayReglas, type Marca, type ReglasEncaje } from '@/lib/conversiones/reglas'
import { evaluarCualificacion } from '@/lib/metrics/cualificacion'
import { cn, formatNumber } from '@/lib/utils'
import { guardarAjustes, pedir, type Conversiones } from './guardar'
import { Apartado, Aviso, Ficha, FilaInterruptor } from './piezas'

/** Meta recomienda unas 50 conversiones por semana y conjunto de anuncios para salir del aprendizaje. */
const POR_SEMANA = 50
const HERRAMIENTA: Record<OrigenLead, string> = {
  typeform: 'Typeform',
  formulario: 'Formulario de la app',
  calendly: 'Calendly',
  externo: 'Otra herramienta',
}
type Datos = { formularios: FormularioLeads[]; personas: PersonaAnonima[]; reglas: ReglasEncaje }

/** Punto de partida cuando nadie ha marcado nada: los tramos de ingresos según la regla de las métricas. */
function propuesta(d: Datos): ReglasEncaje {
  const preguntas: ReglasEncaje['preguntas'] = {}
  for (const p of d.formularios.flatMap((f) => f.preguntas)) {
    const marcas = p.opciones.flatMap((respuesta): [string, Marca][] => {
      const paga = evaluarCualificacion([{ pregunta: p.texto, respuesta }]).puedePagar
      return paga === null ? [] : [[claveTexto(respuesta), paga ? 'si' : 'no']]
    })
    if (marcas.length) preguntas[claveTexto(p.texto)] = Object.fromEntries(marcas)
  }
  return { preguntas, fuera: d.reglas.fuera }
}

function contar(d: Datos, reglas: ReglasEncaje) {
  const v = d.personas
    .filter((p) => p.forms.some((f) => !reglas.fuera.includes(f)))
    .map((p) => juzgarPersona(juzgarRespuestas(p.respuestas, reglas), p.closer))
  return { total: v.length, si: v.filter((x) => x === true).length, no: v.filter((x) => x === false).length }
}

function Pregunta({
  p,
  marcas,
  abierta,
  onMarcar,
}: {
  p: PreguntaFormulario
  marcas: Record<string, Marca>
  abierta: boolean
  onMarcar: (respuesta: string, m: Marca | null) => void
}) {
  const decide = p.opciones.some((o) => marcas[claveTexto(o)])
  // Solo al abrir: si dependiera de las marcas, se cerraría en la mano al quitar la última.
  const [alEntrar] = useState(decide || abierta)
  return (
    <details open={alEntrar} className="group border-b border-border last:border-0">
      <summary className="flex cursor-pointer list-none items-start gap-3 px-3 py-3 text-sm [&::-webkit-details-marker]:hidden">
        <span className={cn('min-w-0 flex-1', !decide && 'text-muted-foreground')}>{p.texto}</span>
        <span className="shrink-0 text-xs leading-5 text-muted-foreground">{decide ? 'Decide' : 'No decide'}</span>
        <ChevronDown
          className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <ul className="space-y-2.5 px-3 pb-4">
        {p.opciones.map((o) => {
          const actual = marcas[claveTexto(o)] ?? null
          return (
            <li key={o} className="flex items-center justify-between gap-3 max-sm:flex-col max-sm:items-stretch">
              <span className="min-w-0 text-sm text-muted-foreground">{o}</span>
              <div
                role="radiogroup"
                aria-label={o}
                className="grid shrink-0 grid-cols-3 overflow-hidden rounded-md border border-border text-xs"
              >
                {(
                  [
                    ['si', 'Encaja'],
                    ['no', 'No encaja'],
                    [null, 'Ignorar'],
                  ] as const
                ).map(([valor, texto]) => (
                  <button
                    key={texto}
                    type="button"
                    role="radio"
                    aria-checked={actual === valor}
                    onClick={() => onMarcar(o, valor)}
                    className={cn(
                      'h-8 border-l border-border px-2.5 transition-colors first:border-l-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-sm:h-10',
                      actual !== valor && 'text-muted-foreground hover:bg-foreground/[0.05]',
                      actual === valor &&
                        (valor === 'si' ? 'bg-brand-500 font-medium text-white' : 'bg-foreground/15 text-foreground')
                    )}
                  >
                    {texto}
                  </button>
                ))}
              </div>
            </li>
          )
        })}
      </ul>
    </details>
  )
}

/** De quién se avisa: se elige el formulario y se marca cada respuesta. El recuento cambia al marcar, antes de guardar. */
export function FichaPerfil({
  tenant,
  conv,
  onCambio,
}: {
  tenant: string
  conv: Conversiones
  onCambio: () => Promise<void>
}) {
  const [d, setD] = useState<Datos | null | undefined>(undefined)
  const [reglas, setReglas] = useState<ReglasEncaje | null>(null)
  const [form, setForm] = useState('')
  const [ocupado, setOcupado] = useState(false)
  useEffect(() => {
    const ac = new AbortController()
    pedir<Datos>(
      `/api/${tenant}/evergreen/settings/integraciones/conversiones?vista=formularios`,
      'GET',
      undefined,
      ac.signal
    ).then(
      (r) => {
        setD(r)
        setReglas(hayReglas(r.reglas) ? r.reglas : propuesta(r))
        setForm(r.formularios.find((f) => f.preguntas.length)?.form ?? r.formularios[0]?.form ?? '')
      },
      () => !ac.signal.aborted && setD(null)
    )
    return () => ac.abort()
  }, [tenant])

  const n = useMemo(() => (d && reglas ? contar(d, reglas) : null), [d, reglas])
  const antes = useMemo(() => (d ? contar(d, d.reglas) : null), [d])
  const sinGuardar = !!d && !!reglas && JSON.stringify(reglas) !== JSON.stringify(d.reglas)
  const elegido = d?.formularios.find((f) => f.form === form)
  const cuenta = !!reglas && !reglas.fuera.includes(form)

  const hacer = async (que: Record<string, string>, bien: string, despues?: () => void) => {
    setOcupado(true)
    try {
      await guardarAjustes(tenant, que)
      toast.success(bien)
      despues?.()
      await onCambio()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'No se ha podido guardar')
    } finally {
      setOcupado(false)
    }
  }
  const marcar = (pregunta: string, respuesta: string, m: Marca | null) =>
    setReglas((r) => {
      if (!r) return r
      const { [claveTexto(respuesta)]: _, ...marcas } = r.preguntas[claveTexto(pregunta)] ?? {}
      if (m) marcas[claveTexto(respuesta)] = m
      const { [claveTexto(pregunta)]: __, ...preguntas } = r.preguntas
      if (Object.keys(marcas).length) preguntas[claveTexto(pregunta)] = marcas
      return { ...r, preguntas }
    })
  const semana = n ? Math.round((n.si / 30) * 7) : 0

  return (
    <Ficha
      titulo="Quién encaja"
      queEs="Las plataformas buscan a más personas como las que les cuentas. Marca qué respuestas te interesan."
    >
      <Apartado>
        <FilaInterruptor
          titulo="Avisar solo de quien encaja"
          detalle="Quien no encaja no llega a Meta, TikTok ni Google Ads: ni su lead, ni su agenda, ni su llamada. Quien compra se avisa siempre."
          activo={conv.estado.soloCualificados}
          disabled={ocupado}
          onCambiar={(v) =>
            void hacer(
              { CONVERSIONES_PERFIL: v ? 'cualificados' : 'todos' },
              v ? 'Solo se avisa de quien encaja' : 'Se avisa de todos los leads'
            )
          }
        />
      </Apartado>
      {d === undefined ? (
        <Apartado titulo="Formulario">
          <Skeleton className="h-9 w-full" />
          <Skeleton className="h-64 w-full" />
        </Apartado>
      ) : d === null || !reglas ? (
        <Apartado titulo="Formulario">
          <p className="text-sm text-muted-foreground">
            No se han podido leer los formularios. Cierra y vuelve a abrir.
          </p>
        </Apartado>
      ) : (
        <>
          <Apartado titulo="Formulario">
            {d.formularios.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                En 30 días no ha llegado ninguna respuesta. Conecta Typeform, Calendly u otra herramienta en{' '}
                <Link className="text-foreground underline" href={`/${tenant}/settings/integraciones`}>
                  Integraciones
                </Link>
                .
              </p>
            ) : (
              <>
                <Select value={form} onValueChange={setForm}>
                  <SelectTrigger aria-label="Formulario">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {d.formularios.map((f) => (
                      <SelectItem key={f.form} value={f.form}>
                        {f.nombre} · {HERRAMIENTA[f.origen]} · {formatNumber(f.personas)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FilaInterruptor
                  titulo="Cuenta como lead"
                  detalle="Apágalo en encuestas o formularios que no son de captación."
                  activo={cuenta}
                  onCambiar={(v) =>
                    setReglas({
                      ...reglas,
                      fuera: v ? reglas.fuera.filter((x) => x !== form) : [...reglas.fuera, form],
                    })
                  }
                />
                {cuenta && elegido && (
                  <>
                    {!hayReglas(d.reglas) && hayReglas(reglas) && (
                      <p className="text-xs text-muted-foreground">
                        Propuesta a partir de los ingresos declarados. Revísala y guarda para usarla.
                      </p>
                    )}
                    {elegido.preguntas.length ? (
                      <div className="rounded-lg border border-border">
                        {elegido.preguntas.map((p, i) => (
                          <Pregunta
                            key={`${form}-${p.texto}`}
                            p={p}
                            abierta={i === 0 && !elegido.preguntas.some((x) => reglas.preguntas[claveTexto(x.texto)])}
                            marcas={reglas.preguntas[claveTexto(p.texto)] ?? {}}
                            onMarcar={(r, m) => marcar(p.texto, r, m)}
                          />
                        ))}
                      </div>
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        Este formulario no tiene preguntas de opciones propias. A quien llega por aquí se le aplican las
                        marcas de los demás.
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground">
                      Un «No encaja» descarta a la persona. Hace falta al menos un «Encaja». La misma pregunta en otro
                      formulario usa la misma marca. Si el closer dice que no encaja, deja de contar.
                    </p>
                  </>
                )}
              </>
            )}
          </Apartado>
          {n && n.total > 0 && (
            <div className="sticky -bottom-6 z-10 -mx-6 -mt-px space-y-3 border-t border-border bg-card px-6 py-4">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 text-sm" aria-live="polite">
                  <p>
                    Encajan <strong className="tabular-nums">{formatNumber(n.si)}</strong> de{' '}
                    <span className="tabular-nums">{formatNumber(n.total)}</span> en 30 días
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {sinGuardar && antes
                      ? `Ahora mismo cuentan ${formatNumber(antes.si)}.`
                      : `${formatNumber(n.no)} no encajan y de ${formatNumber(n.total - n.si - n.no)} no se sabe.`}
                  </p>
                </div>
                <Button
                  disabled={!sinGuardar || ocupado}
                  onClick={() =>
                    void hacer({ CONVERSIONES_REGLAS: JSON.stringify(reglas) }, 'Guardado', () =>
                      setD({ ...d, reglas })
                    )
                  }
                >
                  Guardar
                </Button>
              </div>
              {conv.estado.soloCualificados && semana > 0 && semana < POR_SEMANA && (
                <Aviso>
                  Son unas {formatNumber(semana)} por semana, y a cada plataforma solo van las suyas. Meta aprende mejor
                  con {POR_SEMANA} por conjunto de anuncios: junta campañas y dale tiempo.
                </Aviso>
              )}
            </div>
          )}
        </>
      )}
    </Ficha>
  )
}
