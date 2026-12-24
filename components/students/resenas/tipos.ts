import type { AlumnoResenasAdmin, ReferidoAdmin, ResenaAdmin, VideoAdmin } from '@/lib/students/resenas-servidor'
import type { ConfigReferidos, TocaResena } from '@/lib/students/resenas'
import type { Tono } from '@/components/cobros/tabla'

export type DatosResenas = {
  ok: true
  config: ConfigReferidos
  resenas: ResenaAdmin[]
  videos: VideoAdmin[]
  referidos: ReferidoAdmin[]
  alumnos: AlumnoResenasAdmin[]
  truncada: boolean
}

/** Un alumno con lo último que ha contado y lo que le toca. */
export type FilaResena = {
  alumno: AlumnoResenasAdmin
  resena: ResenaAdmin | null
  videos: VideoAdmin[]
  toca: TocaResena
  porRevisar: boolean
}

export const TONO_TOCA: Record<TocaResena['clave'], Tono> = {
  pedir: 'gris',
  esperando: 'gris',
  hablar: 'rojo',
  revisar: 'ambar',
  revisar_video: 'ambar',
  publicar: 'marca',
  publicada: 'verde',
  sin_permiso: 'gris',
  rechazada: 'gris',
}

export const TONO_VIDEO: Record<VideoAdmin['status'], Tono> = {
  recibido: 'ambar',
  aprobado: 'gris',
  rechazado: 'gris',
}

export type AccionesResenas = {
  ocupado: string | null
  pedirResena: (a: AlumnoResenasAdmin) => void
  moderarResena: (r: ResenaAdmin, status: 'aprobada' | 'rechazada', publishLanding?: boolean) => void
  moderarVideo: (v: VideoAdmin, status: 'aprobado' | 'rechazado', publishLanding?: boolean) => void
  marcarRecompensa: (r: ReferidoAdmin, pagado: boolean) => void
  copiar: (texto: string, aviso: string) => void
}

export const cuantos = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`
