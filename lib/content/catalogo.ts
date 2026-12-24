/** Fases y formatos de una pieza de contenido, en el orden en que avanza el trabajo. */
export const ESTADOS_PIEZA = [
  { value: 'idea', label: 'Idea' },
  { value: 'guionizado', label: 'Guionizado' },
  { value: 'grabado', label: 'Grabado' },
  { value: 'editando', label: 'Editando' },
  { value: 'editado', label: 'Editado' },
  { value: 'publicado', label: 'Publicado' },
] as const

export const TIPOS_PIEZA = [
  { value: 'reel', label: 'Reel' },
  { value: 'short', label: 'Short' },
  { value: 'video_largo', label: 'Vídeo largo' },
  { value: 'carrusel', label: 'Carrusel' },
  { value: 'email', label: 'Email' },
  { value: 'otro', label: 'Otro' },
] as const
