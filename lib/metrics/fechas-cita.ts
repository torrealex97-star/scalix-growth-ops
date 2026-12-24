const enMadrid = (opciones: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('es-ES', { timeZone: 'Europe/Madrid', ...opciones })
const DIA = enMadrid({ weekday: 'long' })
const MES = enMadrid({ month: 'long', year: 'numeric' })
const HORA = enMadrid({ hour: 'numeric', hourCycle: 'h23' })
const mayuscula = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** Mes, día de la semana y franja, en hora de Madrid. null si la cita no tiene fecha. */
export function fechasDeCita(iso: string | null) {
  const cuando = iso ? new Date(iso) : null
  if (!cuando || Number.isNaN(cuando.getTime())) return null
  const h = Number(HORA.format(cuando))
  return {
    mes: mayuscula(MES.format(cuando)),
    dia: mayuscula(DIA.format(cuando)),
    hora: h < 12 ? 'Antes de las 12:00' : h < 16 ? 'De 12:00 a 16:00' : h < 19 ? 'De 16:00 a 19:00' : 'Desde las 19:00',
  }
}
