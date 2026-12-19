'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { Plus, Trash2, FlaskConical, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { enlaceSeguro } from '@/lib/conversaciones/config'
import {
  CANALES_GUION,
  construirPrompt,
  ETIQUETA_CANAL,
  ETIQUETA_FASE,
  guionParaConversacion,
  ETIQUETA_ORIGEN_GUION,
  ORIGENES_GUION,
  FASES_EJEMPLO,
  MAX_EJEMPLO_AGENTE,
  MAX_EJEMPLO_LEAD,
  MAX_EJEMPLOS_POR_FASE,
  MAX_INFO_EMPRESA,
  MAX_INSTRUCCIONES,
  MAX_INSTRUCCIONES_CANAL,
  MAX_TEMA_PROHIBIDO,
  MAX_TEMAS_PROHIBIDOS,
  motivoEjemploEnGuion,
  type AjusteCanal,
  type AjusteOrigen,
  type CanalGuion,
  type EjemploFase,
  type FaseEjemplo,
  type GuionAgente,
  type OrigenGuion,
  type PasoGuion,
} from '@/lib/conversaciones/redactor'
import { cabeEnFase, type Sugerencia } from '@/lib/conversaciones/ejemplos-sugeridos'
import { useTenant } from '@/lib/tenant-context'
import { formatNumber } from '@/lib/utils'
import type { EstadoAgente } from './useAgente'

const campo = 'w-full rounded-lg border border-border bg-muted p-2 text-sm text-foreground'
const MAX_PASOS = 12
const MAX_OBJECIONES = 20
const MAX_HECHOS = 20

/** «Ingresos mensuales» → `ingresos_mensuales`: la clave que se guarda en la cualificación del contacto. */
function aClave(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40)
}

function claveUnica(base: string, usadas: readonly string[]): string {
  const b = base || 'dato'
  if (!usadas.includes(b)) return b
  let n = 2
  while (usadas.includes(`${b.slice(0, 36)}_${n}`)) n++
  return `${b.slice(0, 36)}_${n}`
}

/**
 * Prompt y guion del agente. La IA solo REDACTA: las reglas duras (nada de precios, datos inventados, datos de pago
 * ni hacerse pasar por una persona) mandan sobre cualquier instrucción de aquí y no se pueden editar.
 */
export default function EditorPrompt({ agente }: { agente: EstadoAgente }) {
  const { edicion, historial, setGuion, tenant } = agente
  const [canalVista, setCanalVista] = useState<'general' | CanalGuion>('general')
  const [origenVista, setOrigenVista] = useState<'ninguno' | OrigenGuion>('ninguno')
  if (!edicion) return null
  const guion = edicion.guion
  const cambiar = (parche: Partial<GuionAgente>) => setGuion({ ...guion, ...parche })
  const instrucciones = guion.instrucciones ?? ''
  const infoEmpresa = guion.infoEmpresa ?? ''
  const temas = guion.temasProhibidos ?? []
  const enlace = guion.enlaceAgenda ?? ''
  const enlaceMal = enlace.trim() !== '' && !enlaceSeguro(enlace)

  const pasos = [...guion.pasos]
  const setPaso = (i: number, p: PasoGuion) => cambiar({ pasos: pasos.map((x, j) => (i === j ? p : x)) })

  return (
    <section aria-labelledby="prompt-agente" className="dashboard-card space-y-5 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 id="prompt-agente" className="text-base font-semibold text-foreground">
            Prompt y guion
          </h2>
          <p className="text-xs text-muted-foreground">
            Lo que dices aquí es lo que sigue el agente. Las reglas duras (sin precios, sin inventar, sin datos de pago,
            sin hacerse pasar por una persona) mandan siempre.
          </p>
        </div>
        <Link
          href={`/${tenant}/conversaciones?tab=entrenamiento`}
          className="inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted/40"
        >
          <FlaskConical className="h-3.5 w-3.5" aria-hidden />
          Probar en el simulador
        </Link>
      </div>

      <div className="space-y-1">
        <label htmlFor="instrucciones" className="text-sm font-medium text-foreground">
          Instrucciones para el agente
        </label>
        <Textarea
          id="instrucciones"
          rows={7}
          maxLength={MAX_INSTRUCCIONES}
          value={instrucciones}
          onChange={(e) => cambiar({ instrucciones: e.target.value })}
          placeholder="Cómo quieres que hable y qué priorizar. Ej.: tutea, no uses emojis, si dice que no tiene tiempo ofrécele una llamada de 15 minutos…"
        />
        <p className="text-right text-xs text-muted-foreground">
          {formatNumber(instrucciones.length)} / {formatNumber(MAX_INSTRUCCIONES)}
        </p>
      </div>

      <div className="space-y-1">
        <label htmlFor="info-empresa" className="text-sm font-medium text-foreground">
          Información de la empresa
        </label>
        <p className="text-xs text-muted-foreground">
          Los DATOS de tu negocio: qué incluye el programa, para quién es, horarios, políticas. Es lo que el agente
          consulta para responder; no es cómo se comporta (eso va en las instrucciones). Aquí{' '}
          <strong>no pongas precios</strong>: el agente no los da nunca y, si salen, descarta la respuesta y te pasa la
          conversación.
        </p>
        <Textarea
          id="info-empresa"
          rows={8}
          maxLength={MAX_INFO_EMPRESA}
          value={infoEmpresa}
          onChange={(e) => cambiar({ infoEmpresa: e.target.value })}
          placeholder="Ej.: Programa de 8 semanas con 2 llamadas en directo a la semana. Para dueños de agencias con equipo. Soporte por WhatsApp de lunes a viernes…"
        />
        <p className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
          <span>
            Este texto viaja en cada conversación: cuanto más largo, más caro sale cada mensaje. Escribe lo que el
            agente necesita para responder, no el dossier de la empresa.
          </span>
          <span className="tabular-nums">
            {formatNumber(infoEmpresa.length)} / {formatNumber(MAX_INFO_EMPRESA)}
          </span>
        </p>
      </div>

      <TemasProhibidos temas={temas} onCambiar={(t) => cambiar({ temasProhibidos: t })} />

      <div className="grid gap-3 md:grid-cols-2">
        <label className="space-y-1 text-xs text-muted-foreground">
          Nombre del negocio
          <input
            className={campo}
            maxLength={120}
            value={guion.negocio}
            onChange={(e) => cambiar({ negocio: e.target.value })}
          />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground">
          Tono
          <input
            className={campo}
            maxLength={200}
            value={guion.tono}
            onChange={(e) => cambiar({ tono: e.target.value })}
          />
        </label>
        <label className="space-y-1 text-xs text-muted-foreground md:col-span-2">
          Enlace de agenda (https)
          <input
            className={campo}
            inputMode="url"
            placeholder="https://…"
            value={enlace}
            aria-invalid={enlaceMal}
            onChange={(e) => cambiar({ enlaceAgenda: e.target.value === '' ? null : e.target.value })}
          />
          {enlaceMal ? (
            <span role="alert" className="text-destructive">
              Tiene que empezar por https:// y ser una dirección válida; si no, no se guardará.
            </span>
          ) : (
            <span>
              Es lo único que el agente puede enviar como enlace. También sirve para medir «enlace enviado» en los KPIs.
            </span>
          )}
        </label>
      </div>

      <Lista
        titulo="Qué quiere averiguar (en orden)"
        ayuda="Una cosa por fila. El agente pregunta solo UNA cada vez y se salta lo que el lead ya contó."
        vacio="Aún no hay preguntas."
        max={MAX_PASOS}
        onAnadir={() =>
          cambiar({
            pasos: [
              ...pasos,
              {
                clave: claveUnica(
                  'dato',
                  pasos.map((p) => p.clave)
                ),
                objetivo: '',
              },
            ],
          })
        }
      >
        {pasos.map((p, i) => (
          <Fila
            key={i}
            onQuitar={() => cambiar({ pasos: pasos.filter((_, j) => j !== i) })}
            etiqueta={`pregunta ${i + 1}`}
          >
            <input
              className={campo}
              maxLength={200}
              placeholder="Qué quieres saber (ej.: cuánto factura al mes)"
              value={p.objetivo}
              onChange={(e) => {
                const objetivo = e.target.value
                // La clave sigue al texto mientras no la hayas tocado a mano; así nadie tiene que inventarla.
                const sigue = p.clave === aClave(p.objetivo) || /^dato(_\d+)?$/.test(p.clave)
                setPaso(i, {
                  ...p,
                  objetivo,
                  clave: sigue
                    ? claveUnica(
                        aClave(objetivo),
                        pasos.filter((_, j) => j !== i).map((x) => x.clave)
                      )
                    : p.clave,
                })
              }}
            />
            <input
              className={campo}
              maxLength={300}
              placeholder="Cómo preguntarlo (opcional)"
              value={p.pregunta ?? ''}
              onChange={(e) =>
                setPaso(i, {
                  clave: p.clave,
                  objetivo: p.objetivo,
                  ...(e.target.value ? { pregunta: e.target.value } : {}),
                })
              }
            />
            <p className="text-xs text-muted-foreground">
              Se guarda como <code className="rounded bg-muted px-1">{p.clave}</code>
            </p>
          </Fila>
        ))}
      </Lista>

      <AjustesPorCanal guion={guion} onCambiar={(canales) => cambiar({ canales })} />
      <AjustesPorOrigen guion={guion} onCambiar={(origenes) => cambiar({ origenes })} />

      <EjemplosPorFase guion={guion} onCambiar={(ejemplos) => cambiar({ ejemplos })} />

      <Lista
        titulo="Objeciones frecuentes"
        ayuda="Si el lead pone algo parecido al disparador, responde con esa idea (nunca con precios ni promesas)."
        vacio="Aún no hay objeciones."
        max={MAX_OBJECIONES}
        onAnadir={() => cambiar({ objeciones: [...guion.objeciones, { disparador: '', respuesta: '' }] })}
      >
        {guion.objeciones.map((o, i) => (
          <Fila
            key={i}
            onQuitar={() => cambiar({ objeciones: guion.objeciones.filter((_, j) => j !== i) })}
            etiqueta={`objeción ${i + 1}`}
          >
            <input
              className={campo}
              maxLength={120}
              placeholder="Cuando diga… (ej.: no tengo tiempo)"
              value={o.disparador}
              onChange={(e) =>
                cambiar({
                  objeciones: guion.objeciones.map((x, j) => (j === i ? { ...x, disparador: e.target.value } : x)),
                })
              }
            />
            <input
              className={campo}
              maxLength={400}
              placeholder="Responde con esta idea…"
              value={o.respuesta}
              onChange={(e) =>
                cambiar({
                  objeciones: guion.objeciones.map((x, j) => (j === i ? { ...x, respuesta: e.target.value } : x)),
                })
              }
            />
          </Fila>
        ))}
      </Lista>

      <Lista
        titulo="Hechos que puede repetir"
        ayuda="Datos ciertos y sin precios (qué incluye, para quién es). Lo que no esté aquí, no lo afirma."
        vacio="Aún no hay hechos."
        max={MAX_HECHOS}
        onAnadir={() => cambiar({ hechosPermitidos: [...guion.hechosPermitidos, ''] })}
      >
        {guion.hechosPermitidos.map((h, i) => (
          <Fila
            key={i}
            onQuitar={() => cambiar({ hechosPermitidos: guion.hechosPermitidos.filter((_, j) => j !== i) })}
            etiqueta={`hecho ${i + 1}`}
          >
            <input
              className={campo}
              maxLength={240}
              value={h}
              onChange={(e) =>
                cambiar({ hechosPermitidos: guion.hechosPermitidos.map((x, j) => (j === i ? e.target.value : x)) })
              }
            />
          </Fila>
        ))}
      </Lista>

      <details className="rounded-lg border border-border">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-foreground">
          Ver el prompt final que recibe el modelo
        </summary>
        <div className="space-y-2 px-3 pb-3">
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Canal
            <select
              className="rounded-md border border-border bg-muted p-1 text-xs text-foreground"
              value={canalVista}
              onChange={(e) => setCanalVista(e.target.value as 'general' | CanalGuion)}
            >
              <option value="general">General (sin ajustes de canal)</option>
              {CANALES_GUION.map((c) => (
                <option key={c} value={c}>
                  {ETIQUETA_CANAL[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            Origen
            <select
              className="rounded-md border border-border bg-muted p-1 text-xs text-foreground"
              value={origenVista}
              onChange={(e) => setOrigenVista(e.target.value as 'ninguno' | OrigenGuion)}
            >
              <option value="ninguno">Sin origen declarado</option>
              {ORIGENES_GUION.map((o) => (
                <option key={o} value={o}>
                  {ETIQUETA_ORIGEN_GUION[o]}
                </option>
              ))}
            </select>
          </label>
          <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-xs text-muted-foreground">
            {
              construirPrompt(
                guionParaConversacion(
                  guion,
                  canalVista === 'general' ? '' : canalVista,
                  origenVista === 'ninguno' ? null : origenVista
                ),
                new Set(),
                [],
                null
              ).system
            }
          </pre>
        </div>
      </details>

      <details className="rounded-lg border border-border">
        <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-foreground">
          Versiones anteriores de las instrucciones ({historial.length})
        </summary>
        <div className="space-y-2 px-3 pb-3">
          {historial.length === 0 && (
            <p className="text-xs text-muted-foreground">Todavía no hay versiones guardadas.</p>
          )}
          {historial.map((v) => (
            <div key={v.fecha} className="rounded-md border border-border/60 p-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">{new Date(v.fecha).toLocaleString('es-ES')}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => cambiar({ instrucciones: v.instrucciones })}
                >
                  Restaurar
                </Button>
              </div>
              <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-foreground">
                {v.instrucciones || '(vacío)'}
              </p>
            </div>
          ))}
          <p className="text-xs text-muted-foreground">
            Restaurar solo carga el texto en el editor: no se guarda hasta que pulses Guardar.
          </p>
        </div>
      </details>
    </section>
  )
}

function Lista({
  titulo,
  ayuda,
  vacio,
  max,
  onAnadir,
  children,
}: {
  titulo: string
  ayuda: string
  vacio: string
  max: number
  onAnadir: () => void
  children: React.ReactNode[]
}) {
  const n = children.length
  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-sm font-medium text-foreground">{titulo}</h3>
        <p className="text-xs text-muted-foreground">{ayuda}</p>
      </div>
      {n === 0 && <p className="text-xs text-muted-foreground">{vacio}</p>}
      <div className="space-y-2">{children}</div>
      <Button type="button" size="sm" variant="outline" disabled={n >= max} onClick={onAnadir}>
        <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
        Añadir
      </Button>
    </div>
  )
}

function Fila({ children, onQuitar, etiqueta }: { children: React.ReactNode; onQuitar: () => void; etiqueta: string }) {
  return (
    <div className="flex items-start gap-2 rounded-lg border border-border bg-card p-2">
      <div className="min-w-0 flex-1 space-y-1.5">{children}</div>
      <Button type="button" size="icon" variant="ghost" onClick={onQuitar}>
        <Trash2 className="h-4 w-4" aria-hidden />
        <span className="sr-only">Quitar {etiqueta}</span>
      </Button>
    </div>
  )
}

/**
 * Palabras o temas que el agente no debe mencionar. Van al prompt Y se comprueban en el texto que genera el modelo: si
 * aparece alguno, la respuesta se descarta y la conversación pasa a una persona. Se buscan sin importar mayúsculas ni
 * tildes y desde el inicio de palabra («precio» también atrapa «precios»).
 */
function TemasProhibidos({ temas, onCambiar }: { temas: readonly string[]; onCambiar: (t: string[]) => void }) {
  const [nuevo, setNuevo] = useState('')
  const lleno = temas.length >= MAX_TEMAS_PROHIBIDOS

  function anadir() {
    const t = nuevo.trim().slice(0, MAX_TEMA_PROHIBIDO)
    if (!t || lleno || temas.some((x) => x.toLowerCase() === t.toLowerCase())) return setNuevo('')
    onCambiar([...temas, t])
    setNuevo('')
  }

  return (
    <div className="space-y-2">
      <div>
        <h3 className="text-sm font-medium text-foreground">Temas prohibidos</h3>
        <p className="text-xs text-muted-foreground">
          Palabras o temas que el agente no debe mencionar (ej.: competencia, política, garantía de resultados). Si el
          modelo los nombra, la respuesta no sale y te pasa la conversación. Los precios, los datos de pago y hacerse
          pasar por una persona ya están prohibidos siempre.
        </p>
      </div>
      {temas.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {temas.map((t) => (
            <li
              key={t}
              className="flex items-center gap-1 rounded-full border border-border bg-card py-0.5 pl-2.5 pr-1 text-xs"
            >
              {t}
              <button
                type="button"
                onClick={() => onCambiar(temas.filter((x) => x !== t))}
                className="rounded-full p-0.5 hover:bg-muted"
              >
                <X className="h-3 w-3" aria-hidden />
                <span className="sr-only">Quitar {t}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <input
          className={campo}
          maxLength={MAX_TEMA_PROHIBIDO}
          value={nuevo}
          disabled={lleno}
          aria-label="Nuevo tema prohibido"
          placeholder={lleno ? `Máximo ${MAX_TEMAS_PROHIBIDOS} temas` : 'Escribe un tema y pulsa Intro'}
          onChange={(e) => setNuevo(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault()
              anadir()
            }
          }}
        />
        <Button type="button" size="sm" variant="outline" disabled={lleno || !nuevo.trim()} onClick={anadir}>
          Añadir
        </Button>
      </div>
    </div>
  )
}

/**
 * Sugerencias desde borradores aprobados: lo que una persona aprobó (o corrigió) es la mejor muestra de «así quiero que
 * conteste». Se piden con el botón (sin sondeo), se anonimizan y NO se guardan solas: se añaden al editor y pasan por
 * las mismas reglas duras al guardar.
 */
function SugerenciasDeBorradores({
  ejemplos,
  onCambiar,
}: {
  ejemplos: EjemploFase[]
  onCambiar: (e: EjemploFase[]) => void
}) {
  const tenant = useTenant()
  const [estado, setEstado] = useState<'inicial' | 'cargando' | 'listo' | 'error'>('inicial')
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([])
  const [aprobados, setAprobados] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const ctl = useRef<AbortController | null>(null)
  useEffect(() => () => ctl.current?.abort(), [])

  async function cargar() {
    ctl.current?.abort()
    const c = new AbortController()
    ctl.current = c
    setEstado('cargando')
    setError(null)
    try {
      const res = await fetch(`/api/${tenant}/evergreen/conversaciones/agente/ejemplos-sugeridos`, { signal: c.signal })
      const body = await res.json().catch(() => ({}))
      if (c.signal.aborted) return
      if (!res.ok) {
        setError(body.error ?? 'No se pudieron cargar las sugerencias')
        setEstado('error')
        return
      }
      setSugerencias(body.sugerencias ?? [])
      setAprobados(body.borradoresAprobados ?? 0)
      setEstado('listo')
    } catch (e) {
      if (c.signal.aborted) return
      setError(e instanceof Error ? e.message : 'No se pudieron cargar las sugerencias')
      setEstado('error')
    }
  }

  function anadir(sg: Sugerencia, fase: FaseEjemplo) {
    if (!cabeEnFase(ejemplos, fase)) return
    onCambiar([...ejemplos, { fase, lead: sg.lead, agente: sg.agente }])
    setSugerencias((l) => l.filter((x) => x.eventoId !== sg.eventoId))
  }

  return (
    <div className="space-y-2 rounded-lg border border-dashed border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-foreground">Desde borradores aprobados</h4>
          <p className="text-xs text-muted-foreground">
            Usa como ejemplo lo que ya aprobaste o corregiste. Se quitan correos, teléfonos y usuarios, pero revisa que
            no quede nada que identifique a nadie.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={estado === 'cargando'} onClick={cargar}>
          {estado === 'cargando' ? 'Buscando…' : estado === 'inicial' ? 'Buscar sugerencias' : 'Actualizar'}
        </Button>
      </div>
      {estado === 'error' && <p className="text-xs text-destructive">{error}</p>}
      {estado === 'listo' && sugerencias.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {aprobados === 0
            ? 'Aún no hay borradores aprobados. Aprueba algunos en modo Borrador y vuelve.'
            : 'Los borradores aprobados no sirven como ejemplo (repetidos, demasiado largos o con una regla rota).'}
        </p>
      )}
      {sugerencias.map((sg) => (
        <div key={sg.eventoId} className="space-y-1 rounded-md bg-muted p-2 text-xs">
          {sg.lead && (
            <p className="text-muted-foreground">
              <span className="font-medium text-foreground">Lead:</span> {sg.lead}
            </p>
          )}
          <p className="text-muted-foreground">
            <span className="font-medium text-foreground">Agente:</span> {sg.agente}
            {sg.editado && <span className="ml-1 text-foreground">(corregido por una persona)</span>}
          </p>
          <div className="flex flex-wrap items-center gap-1">
            {FASES_EJEMPLO.map((f) => (
              <Button
                key={f}
                type="button"
                size="sm"
                variant={f === sg.fase ? 'default' : 'outline'}
                disabled={!cabeEnFase(ejemplos, f)}
                onClick={() => anadir(sg, f)}
              >
                + {ETIQUETA_FASE[f]}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

const AYUDA_FASE: Record<FaseEjemplo, string> = {
  apertura: 'El primer mensaje: cómo saluda y engancha.',
  cualificacion: 'Cómo pregunta para entender su situación, una cosa cada vez.',
  objecion: 'Cómo responde cuando el lead duda o pone una pega.',
  propuesta_llamada: 'Cómo propone la llamada y envía el enlace de agenda.',
}

/** Mensajes de ejemplo del agente que romperían una regla dura: la pantalla los marca y no deja guardar. */
export function ejemplosInvalidos(guion: GuionAgente): number {
  return (guion.ejemplos ?? []).filter((e) => motivoEjemploEnGuion(e, guion)).length
}

/**
 * Ejemplos de buenas respuestas por fase. A un modelo le enseña más un ejemplo que una instrucción. Enseñan estilo y
 * estructura (no datos), y un ejemplo que rompa una regla dura (precio, enlace ajeno, tema prohibido…) no se guarda.
 */
function EjemplosPorFase({ guion, onCambiar }: { guion: GuionAgente; onCambiar: (e: EjemploFase[]) => void }) {
  const ejemplos = [...(guion.ejemplos ?? [])]
  const cambiarUno = (i: number, p: Partial<EjemploFase>) =>
    onCambiar(ejemplos.map((e, j) => (i === j ? { ...e, ...p } : e)))

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Fases y ejemplos</h3>
        <p className="text-xs text-muted-foreground">
          Escribe cómo contestaría tu mejor setter en cada fase. El agente imita el estilo, la longitud y la estructura;
          no copia cifras. Hasta {MAX_EJEMPLOS_POR_FASE} por fase. Un ejemplo que rompa una regla (precio, datos de
          pago, un enlace que no sea el de agenda, un tema prohibido) no se puede guardar.
        </p>
      </div>
      <SugerenciasDeBorradores ejemplos={ejemplos} onCambiar={onCambiar} />
      {FASES_EJEMPLO.map((fase) => {
        const delaFase = ejemplos.map((e, i) => ({ e, i })).filter((x) => x.e.fase === fase)
        return (
          <div key={fase} className="space-y-2 rounded-lg border border-border p-3">
            <div>
              <h4 className="text-sm font-medium text-foreground">{ETIQUETA_FASE[fase]}</h4>
              <p className="text-xs text-muted-foreground">{AYUDA_FASE[fase]}</p>
            </div>
            {delaFase.map(({ e, i }) => {
              const motivo = motivoEjemploEnGuion(e, guion)
              return (
                <Fila
                  key={i}
                  onQuitar={() => onCambiar(ejemplos.filter((_, j) => j !== i))}
                  etiqueta={`ejemplo de ${ETIQUETA_FASE[fase]}`}
                >
                  <input
                    className={campo}
                    maxLength={MAX_EJEMPLO_LEAD}
                    aria-label="Lo que dice el lead"
                    placeholder="El lead dice… (ej.: me interesa pero no sé si es para mí)"
                    value={e.lead}
                    onChange={(ev) => cambiarUno(i, { lead: ev.target.value })}
                  />
                  <Textarea
                    rows={2}
                    maxLength={MAX_EJEMPLO_AGENTE}
                    aria-label="Cómo responde el agente"
                    aria-invalid={!!motivo}
                    placeholder="El agente responde… (1–3 frases, una sola pregunta)"
                    value={e.agente}
                    onChange={(ev) => cambiarUno(i, { agente: ev.target.value })}
                  />
                  {motivo && (
                    <p role="alert" className="text-xs text-destructive">
                      Este ejemplo rompería una regla ({motivo}): corrígelo o no se guardará.
                    </p>
                  )}
                </Fila>
              )
            })}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={delaFase.length >= MAX_EJEMPLOS_POR_FASE}
              onClick={() => onCambiar([...ejemplos, { fase, lead: '', agente: '' }])}
            >
              <Plus className="mr-1 h-3.5 w-3.5" aria-hidden />
              Añadir ejemplo
            </Button>
          </div>
        )
      })}
    </div>
  )
}

/**
 * Lo que cambia de un canal a otro: el nombre del negocio y el enlace de agenda (si ese canal usa otros), el tono y unas
 * instrucciones propias (los datos y las reglas son comunes). El tono del canal SUSTITUYE al general; sus instrucciones
 * se AÑADEN a las generales. Vacío = usa lo general.
 */
function AjustesPorCanal({
  guion,
  onCambiar,
}: {
  guion: GuionAgente
  onCambiar: (c: Partial<Record<CanalGuion, AjusteCanal>>) => void
}) {
  const canales = guion.canales ?? {}
  const poner = (canal: CanalGuion, p: Partial<AjusteCanal>) =>
    onCambiar({ ...canales, [canal]: { ...canales[canal], ...p } })

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Ajustes por canal</h3>
        <p className="text-xs text-muted-foreground">
          Cada canal se habla distinto y puede tener su propia marca y agenda. El nombre, el enlace y el tono del canal
          sustituyen a los generales; sus instrucciones se añaden a las generales. Si lo dejas vacío, usa lo general.
          Los datos, las preguntas y las reglas son los mismos.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {CANALES_GUION.map((canal) => {
          const a = canales[canal] ?? {}
          const instr = a.instrucciones ?? ''
          const enlaceCanal = a.enlaceAgenda ?? ''
          const enlaceCanalMal = enlaceCanal.trim() !== '' && !enlaceSeguro(enlaceCanal)
          return (
            <div key={canal} className="space-y-2 rounded-lg border border-border p-3">
              <h4 className="text-sm font-medium text-foreground">{ETIQUETA_CANAL[canal]}</h4>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Nombre del negocio (vacío = «{guion.negocio || 'sin nombre'}»)
                <input
                  className={campo}
                  maxLength={120}
                  value={a.negocio ?? ''}
                  onChange={(e) => poner(canal, { negocio: e.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Enlace de agenda (vacío = el general)
                <input
                  className={campo}
                  type="url"
                  inputMode="url"
                  placeholder={guion.enlaceAgenda ?? 'https://…'}
                  aria-invalid={enlaceCanalMal}
                  value={enlaceCanal}
                  onChange={(e) => poner(canal, { enlaceAgenda: e.target.value === '' ? undefined : e.target.value })}
                />
                {enlaceCanalMal && <span className="text-destructive">Tiene que empezar por https://</span>}
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Tono (vacío = «{guion.tono}»)
                <input
                  className={campo}
                  maxLength={200}
                  value={a.tono ?? ''}
                  onChange={(e) => poner(canal, { tono: e.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Instrucciones solo para {ETIQUETA_CANAL[canal]}
                <Textarea
                  rows={4}
                  maxLength={MAX_INSTRUCCIONES_CANAL}
                  value={instr}
                  onChange={(e) => poner(canal, { instrucciones: e.target.value })}
                  placeholder="Ej.: mensajes aún más cortos y cercanos, sin enlaces hasta que lo pida"
                />
              </label>
              <p className="text-right text-xs tabular-nums text-muted-foreground">
                {formatNumber(instr.length)} / {formatNumber(MAX_INSTRUCCIONES_CANAL)}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}

const AYUDA_ORIGEN: Record<OrigenGuion, string> = {
  comentario: 'Alguien comentó una publicación y le abriste conversación: ya te conoce de un contenido concreto.',
  seguidor: 'Un seguidor al que escribiste tú primero: no te esperaba, así que el primer mensaje manda.',
  privado: 'Escribió él por iniciativa propia: ya tiene interés, no hace falta calentar.',
}

/**
 * Lo que cambia según CÓMO llegó la persona (comentario, seguidor o privado): solo tono e instrucciones. Los datos, el
 * enlace de agenda y las reglas siguen siendo comunes. Hace falta que el workflow de GHL mande el campo `origen`; sin
 * origen declarado el agente usa el guion general (nunca lo adivina).
 */
function AjustesPorOrigen({
  guion,
  onCambiar,
}: {
  guion: GuionAgente
  onCambiar: (o: Partial<Record<OrigenGuion, AjusteOrigen>>) => void
}) {
  const origenes = guion.origenes ?? {}
  const poner = (origen: OrigenGuion, p: Partial<AjusteOrigen>) =>
    onCambiar({ ...origenes, [origen]: { ...origenes[origen], ...p } })

  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-sm font-medium text-foreground">Ajustes por origen</h3>
        <p className="text-xs text-muted-foreground">
          No se habla igual a quien responde a un comentario que a quien escribe por privado. Estos ajustes solo cambian
          el tono y las instrucciones; los datos, el enlace y las reglas no. Requieren que el workflow de GHL envíe el
          campo <code>origen</code> (comentario, seguidor o privado); si no lo envía, se usa el guion general.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {ORIGENES_GUION.map((origen) => {
          const a = origenes[origen] ?? {}
          const instr = a.instrucciones ?? ''
          return (
            <div key={origen} className="space-y-2 rounded-lg border border-border p-3">
              <div>
                <h4 className="text-sm font-medium text-foreground">{ETIQUETA_ORIGEN_GUION[origen]}</h4>
                <p className="text-xs text-muted-foreground">{AYUDA_ORIGEN[origen]}</p>
              </div>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Tono (vacío = el del canal o el general)
                <input
                  className={campo}
                  maxLength={200}
                  value={a.tono ?? ''}
                  onChange={(e) => poner(origen, { tono: e.target.value })}
                />
              </label>
              <label className="block space-y-1 text-xs text-muted-foreground">
                Instrucciones para este origen
                <Textarea
                  rows={4}
                  maxLength={MAX_INSTRUCCIONES_CANAL}
                  value={instr}
                  onChange={(e) => poner(origen, { instrucciones: e.target.value })}
                  placeholder="Ej.: menciona que viste su comentario y pregúntale qué le llamó la atención"
                />
              </label>
              <p className="text-right text-xs tabular-nums text-muted-foreground">
                {formatNumber(instr.length)} / {formatNumber(MAX_INSTRUCCIONES_CANAL)}
              </p>
            </div>
          )
        })}
      </div>
    </div>
  )
}
