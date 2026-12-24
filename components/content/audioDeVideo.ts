// El audio del vídeo, sacado en el propio navegador: a transcribir viaja solo la voz (mono, 16 kHz), en trozos que
// caben en una petición. Así el vídeo no pasa por nuestro servidor y su peso no importa.
const HZ = 16_000
const TROZO_S = 120
/** Por encima, el navegador puede quedarse sin memoria al abrirlo entero. */
export const MAX_BYTES_AUDIO = 700 * 1024 * 1024

export type TrozoAudio = { desde: number; wav: Blob }

/** Muestra más tranquila de los últimos 5 s del trozo, para no partir una palabra. */
export function corteTranquilo(m: Float32Array, desde: number, hasta: number): number {
  const v = HZ / 10
  let mejor = hasta
  let min = Infinity
  for (let i = Math.max(desde, hasta - 5 * HZ); i + v <= hasta; i += v) {
    let e = 0
    for (let k = i; k < i + v; k++) e += Math.abs(m[k])
    if (e < min) {
      min = e
      mejor = i + v / 2
    }
  }
  return mejor
}

export function wavMono(m: Float32Array, hz = HZ): ArrayBuffer {
  const b = new ArrayBuffer(44 + m.length * 2)
  const d = new DataView(b)
  const txt = (o: number, s: string) => [...s].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)))
  txt(0, 'RIFF')
  d.setUint32(4, 36 + m.length * 2, true)
  txt(8, 'WAVEfmt ')
  d.setUint32(16, 16, true)
  d.setUint16(20, 1, true)
  d.setUint16(22, 1, true)
  d.setUint32(24, hz, true)
  d.setUint32(28, hz * 2, true)
  d.setUint16(32, 2, true)
  d.setUint16(34, 16, true)
  txt(36, 'data')
  d.setUint32(40, m.length * 2, true)
  for (let i = 0; i < m.length; i++) d.setInt16(44 + i * 2, Math.max(-1, Math.min(1, m[i])) * 0x7fff, true)
  return b
}

export async function audioEnTrozos(file: File): Promise<{ duracion: number; trozos: TrozoAudio[] }> {
  if (file.size > MAX_BYTES_AUDIO) throw new Error('El vídeo es demasiado grande para analizarlo aquí (máximo 700 MB).')
  const ctx = new OfflineAudioContext(1, 1, HZ)
  let audio: AudioBuffer
  try {
    audio = await ctx.decodeAudioData(await file.arrayBuffer())
  } catch {
    throw new Error('Este navegador no puede leer el audio del vídeo. Prueba con Chrome o con un MP4.')
  }
  const m = new Float32Array(audio.length)
  for (let c = 0; c < audio.numberOfChannels; c++) {
    const canal = audio.getChannelData(c)
    for (let i = 0; i < m.length; i++) m[i] += canal[i] / audio.numberOfChannels
  }
  const trozos: TrozoAudio[] = []
  for (let i = 0; i < m.length;) {
    const fin = i + TROZO_S * HZ >= m.length ? m.length : corteTranquilo(m, i, i + TROZO_S * HZ)
    trozos.push({ desde: i / HZ, wav: new Blob([wavMono(m.subarray(i, fin))], { type: 'audio/wav' }) })
    i = fin
  }
  return { duracion: audio.duration, trozos }
}
