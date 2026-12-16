// Avisos entre capas. Los servicios emiten y la vista escucha, así ninguno de ellos necesita importarla.
// Es síncrono: emitir() vuelve cuando terminaron los que escuchan, en el orden en que se anotaron.

interface Avisos {
  /** Cambió algo que puede afectar a toda la pantalla. */
  todo: [];
  /** Cambió algo que se ve en el tablero o en la banda de arriba. */
  tablero: [];
  /** Entró algo al registro de una tarea. */
  registro: [tareaId: string];
  registroCargado: [tareaId: string];
  /** Cambió el modelo real u otro dato de la cabecera de una tarea. */
  tarea: [tareaId: string];
  /** Ya se sabe en qué repos y ramas trabajó una tarea. */
  repos: [tareaId: string];
  /** Se quiso cerrar una tarea y falta commit, push o PR, o no se pudo revisar git (falla). */
  cierrePendiente: [tareaId: string, falta: { items: string[]; det: string[]; rama: string; falla?: string }];
  /** Cambió un mensaje que ya estaba en el chat. */
  chat: [];
  orqEmpezo: [];
  /** El Orquestador dio un paso más del turno en curso. */
  orqAvance: [];
  /** Terminó de leerse el estado guardado. */
  estadoCargado: [];
  /** Puede haber trabajo para arrancar o novedades para repartir. Lo atiende el planificador. */
  planificar: [];
  /** Puede haber consultas o tareas para que decida el Orquestador. */
  triar: [];
  /** Mensaje de HiveAgents para el Orquestador; espera si está ocupado. */
  alOrquestador: [texto: string];
  /** Texto corto para mostrar unos segundos. */
  mensaje: [texto: string];
}
type Oyente<K extends keyof Avisos> = (...a: Avisos[K]) => void;
const oyentes: { [K in keyof Avisos]?: Oyente<K>[] } = {};

export function oir<K extends keyof Avisos>(k: K, f: Oyente<K>) {
  ((oyentes[k] ||= []) as Oyente<K>[]).push(f);
}
export function emitir<K extends keyof Avisos>(k: K, ...a: Avisos[K]) {
  for (const f of (oyentes[k] || []) as Oyente<K>[]) f(...a);
}
