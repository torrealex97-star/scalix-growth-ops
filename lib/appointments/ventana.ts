// Qué citas necesita la pantalla de Agendas al abrir. El calendario mira esta semana y lo que viene: descargar todo
// el histórico en cada apertura crecía con cada mes de actividad. Las demás vistas sí cuentan sobre todas las citas.

const DIAS_RECIENTES = 30

/** Desde cuándo se cargan citas al abrir el calendario. Lo futuro entra siempre. */
export function inicioReciente(ahora: Date): Date {
  return new Date(ahora.getFullYear(), ahora.getMonth(), ahora.getDate() - DIAS_RECIENTES)
}

/** ¿Lo que se está mirando incluye citas anteriores a lo ya cargado? */
export function necesitaHistorial(vista: string, inicioVisible: Date, desde: Date): boolean {
  return vista !== 'calendario' || inicioVisible < desde
}
