// Loop: una tarea que se repite, una vuelta por vez, hasta cumplir una condición o hasta que un freno la detenga. Acá están las reglas, sin
// procesos ni pantalla. Solo el reloj de HiveAgents decide cuándo arranca una vuelta: nunca hay dos a la vez ni se acumulan las perdidas.
import { sinBloques } from './bloques.ts';
import type { Loop, Tarea } from './tipos.ts';

export const MAX_VUELTAS = 50;
export const MIN_INTERVALO = 5;
const MAX_INTERVALO = 7 * 24 * 60;
/** Seguidas, antes de pausar. */
const SIN_AVANCE = 3,
  FALLAS = 2;
export const MINUTO = 60e3;

/** El loop de la tarea, si todavía no terminó. */
export const loopVivo = (t?: Tarea | null): Loop | undefined => (t?.loop && t.loop.estado !== 'terminado' && t.estado !== 'hecha' ? t.loop : undefined);
/** Hay una vuelta empezada: lo que se haga ahora es parte de ella. */
export const enVuelta = (l: Loop) => l.vuelta > l.hist.length;
/** Pausado y quieto: no arranca nada hasta que lo reanuden. Con pausa pero sin estar quieto, está terminando la vuelta. */
export const detenido = (t: Tarea) => loopVivo(t)?.estado === 'pausado' && t.estado === 'interrumpida';
/** Entre dos vueltas, o por empezar la primera. */
export const enEspera = (t: Tarea) => {
  const l = loopVivo(t);
  return !!l && t.estado === 'encola' && !enVuelta(l);
};

const entero = (v: unknown) => (typeof v === 'number' || (typeof v === 'string' && v.trim()) ? Number(v) : NaN);
export interface Limites {
  max?: number;
  cadaMin?: number;
}
/** Los límites pedidos, o por qué no se aceptan. Solo los que vinieron. */
export function leerLimites(a: { max_vueltas?: unknown; cada_min?: unknown }): Limites | string {
  const r: Limites = {};
  if (a.max_vueltas != null) {
    r.max = entero(a.max_vueltas);
    if (!Number.isInteger(r.max) || r.max < 1 || r.max > MAX_VUELTAS) return `El máximo de vueltas tiene que ser un número entero de 1 a ${MAX_VUELTAS}.`;
  }
  if (a.cada_min != null) {
    r.cadaMin = entero(a.cada_min);
    if (!Number.isInteger(r.cadaMin) || r.cadaMin < MIN_INTERVALO || r.cadaMin > MAX_INTERVALO)
      return `El intervalo tiene que ser de ${MIN_INTERVALO} minutos o más, en minutos enteros (hasta 7 días).`;
  }
  return r;
}
/** El loop que pide una acción, listo para guardar, o por qué no se puede crear. */
export function leerLoop(v: unknown): Loop | string {
  const a = (v && typeof v === 'object' ? v : {}) as { hasta?: unknown; ritmo?: unknown; max_vueltas?: unknown; cada_min?: unknown };
  // En una línea: con saltos podría pasar por otro renglón de la tarjeta que se aprueba.
  const hasta = String(a.hasta || '').replace(/\s+/g, ' ').trim();
  if (!hasta) return 'Falta la condición para terminar el loop ("hasta").';
  if (a.ritmo !== 'seguido' && a.ritmo !== 'intervalo') return 'El ritmo del loop tiene que ser "seguido" o "intervalo".';
  if (a.max_vueltas == null) return `Falta el máximo de vueltas del loop (de 1 a ${MAX_VUELTAS}).`;
  const intervalo = a.ritmo === 'intervalo';
  if (intervalo && a.cada_min == null) return `Falta cada cuántos minutos se repite (${MIN_INTERVALO} o más).`;
  const l = leerLimites(intervalo ? a : { max_vueltas: a.max_vueltas });
  if (typeof l === 'string') return l;
  return { hasta, ritmo: a.ritmo, ...(intervalo && { cadaMin: l.cadaMin! }), max: l.max!, estado: 'activo', vuelta: 0, sinAvance: 0, fallas: 0, hist: [] };
}
export const cada = (min = 0) => (min % 60 ? `cada ${min} min` : min === 60 ? 'cada hora' : `cada ${min / 60} h`);
export const ritmoTxt = (l: Pick<Loop, 'ritmo' | 'cadaMin'>) => (l.ritmo === 'seguido' ? 'una vuelta detrás de otra' : `${cada(l.cadaMin)} desde que termina la anterior`);

export interface Cierre {
  cumplido: boolean;
  avance: boolean;
  evidencia: string;
  notas: string;
  /** No cerró bien: se cortó, no mandó el bloque o no se entiende. */
  falla?: boolean;
}
/** El bloque `vuelta` con el que el agente cierra. Sin él, o si no se entiende, la vuelta cuenta como fallada y sin avance. */
export function leerVuelta(texto: string): Cierre {
  const i = texto.toLowerCase().lastIndexOf('```vuelta');
  const mal = (por: string): Cierre => ({
    cumplido: false,
    avance: false,
    falla: true,
    evidencia: por,
    // Igual sirve de algo: es lo último que contó.
    notas: sinBloques(i < 0 ? texto : texto.slice(0, i)).trim().slice(-NOTAS)
  });
  if (i < 0) return mal('Terminó sin el bloque vuelta.');
  const resto = texto.slice(i + '```vuelta'.length);
  let j: { cumplido?: unknown; avance?: unknown; evidencia?: unknown; notas?: unknown } | undefined;
  // Las notas pueden traer su propio ``` o saltos de línea sin escapar, que JSON no acepta.
  for (const fin of [resto.indexOf('```'), resto.lastIndexOf('```')])
    for (const s of [resto.slice(0, fin < 0 ? undefined : fin), resto.slice(0, fin < 0 ? undefined : fin).replace(/[\r\n\t]+/g, ' ')])
      try {
        j ??= JSON.parse(s);
      } catch {}
  if (!j || typeof j !== 'object' || typeof j.cumplido !== 'boolean') return mal('El bloque vuelta no se entiende.');
  const evidencia = String(j.evidencia ?? '').trim().slice(0, EVIDENCIA),
    notas = String(j.notas ?? '').trim().slice(0, NOTAS);
  if (j.cumplido && !evidencia) return { ...mal('Dijo que la condición se cumplió, pero sin evidencia.'), notas };
  return { cumplido: j.cumplido, avance: j.cumplido || j.avance === true, evidencia, notas };
}
const NOTAS = 6000,
  EVIDENCIA = 1000;

export type Decision =
  | { que: 'cumplido' | 'max' | 'pausa'; motivo: string }
  | { que: 'seguir' }
  | { que: 'esperar'; proxima: number };
/** Qué sigue después de una vuelta que terminó en ahora. No cambia el loop que recibe: devuelve cómo queda. */
export function decidir(l: Loop, c: Cierre, uso: Pick<Loop['hist'][number], 'durMs' | 'tokIn' | 'tokOut'>, ahora: number): { loop: Loop; d: Decision } {
  const { proxima: _, dicho: _d, deVuelta: _v, escrito: _e, cancelado: _c, ...base } = l;
  const n = l.hist.length + 1;
  const loop: Loop = {
    ...base,
    vuelta: n,
    sinAvance: c.avance ? 0 : l.sinAvance + 1,
    fallas: c.falla ? l.fallas + 1 : 0,
    notas: c.notas || (c.falla ? l.notas : ''),
    hist: [...l.hist, { n, t: ahora, ...uso, avance: c.avance, evidencia: c.evidencia }]
  };
  const cierra = (que: 'cumplido' | 'max' | 'pausa', motivo: string) => {
    loop.estado = que === 'pausa' ? 'pausado' : 'terminado';
    loop.motivo = motivo;
    return { loop, d: { que, motivo } };
  };
  if (c.cumplido) return cierra('cumplido', 'Cumplió la condición.');
  if (n >= l.max) return cierra('max', `Llegó al máximo de ${l.max === 1 ? '1 vuelta' : l.max + ' vueltas'} sin cumplir la condición.`);
  if (loop.fallas >= FALLAS) return cierra('pausa', `${FALLAS} vueltas seguidas con error o sin cerrar bien. La última: ${c.evidencia}`);
  if (l.ritmo === 'seguido' && loop.sinAvance >= SIN_AVANCE) return cierra('pausa', `${SIN_AVANCE} vueltas seguidas sin avance.`);
  if (l.estado === 'pausado') return cierra('pausa', l.motivo || PAUSA);
  delete loop.motivo;
  if (l.ritmo === 'seguido') return { loop, d: { que: 'seguir' } };
  loop.proxima = ahora + l.cadaMin! * MINUTO;
  return { loop, d: { que: 'esperar', proxima: loop.proxima } };
}
/** Por qué una tarea en cola no arranca otra vuelta todavía. Un turno que sigue con la vuelta en curso no espera nada. */
export const frenoLoop = (t: Tarea, ahora: number, usoAlto: boolean): 'loop' | 'uso' | undefined =>
  !enEspera(t) ? undefined : (t.loop!.proxima || 0) > ahora ? 'loop' : usoAlto ? 'uso' : undefined;

const PAUSA = 'Lo pausaste.';
/** Deja terminar la vuelta en curso. Entre vueltas, queda quieto ya. */
export function pausar(t: Tarea, motivo = PAUSA) {
  const l = loopVivo(t);
  if (!l) return;
  l.estado = 'pausado';
  l.motivo = motivo;
  delete l.proxima;
  if (!enVuelta(l) && t.estado === 'encola') t.estado = 'interrumpida';
}
export function terminar(t: Tarea, motivo: string) {
  const l = loopVivo(t);
  if (!l) return;
  l.estado = 'terminado';
  l.motivo = motivo;
  for (const k of ['proxima', 'deVuelta', 'dicho', 'escrito', 'cancelado'] as const) delete l[k];
  if (t.frena === 'loop') delete t.frena;
  if (!enVuelta(l)) t.sesion = l.previa || null;
  aPrevia(t);
}
/** Una vuelta que no llegó a empezar no dejó sesión: la tarea que termina sigue en la de antes. */
export function aPrevia(t: Tarea) {
  if (t.loop?.estado === 'terminado' && !t.sesion) t.sesion = t.loop.previa || null;
}
const unir = (...L: (string | undefined)[]) => L.filter(Boolean).join('\n\n') || undefined;
/** s sin lo que tiene adelante, si es p. */
export const sacar = (s: string | null | undefined, p?: string | null) => (p && s?.startsWith(p) ? s.slice(p.length).trim() : s) || undefined;
/** Le escribieron algo que va en el próximo turno. */
export const anotar = (l: Loop, s: string) => void (l.escrito = unir(l.escrito, s));
/** El agente recibió s, o todo lo que le habían escrito. */
export function recibido(l: Loop, s = l.escrito) {
  if (!s) return;
  l.dicho = unir(l.dicho, s);
  l.escrito = sacar(l.escrito, s);
}
/** Todo lo que le escribieron en la vuelta, lo haya recibido o no. */
export const palabras = (l: Loop, ...mas: string[]) => unir(l.dicho, l.escrito, ...mas);
/** La persona detuvo la vuelta: lo que esperaba salir se reemplaza si escribe otra cosa. Entre vueltas no hay nada que reemplazar. */
export function cancelar(t: Tarea) {
  const l = loopVivo(t);
  if (l && enVuelta(l)) l.cancelado = { mensaje: t.mensaje || '', escrito: l.escrito || '' };
}
/** Arranca un turno: si no seguía una vuelta, empieza otra. Devuelve los permisos que valen en él. */
export function abrirTurno(l: Loop, permisos: string[]) {
  if (!enVuelta(l)) {
    l.vuelta = l.hist.length + 1;
    delete l.deVuelta;
    delete l.dicho;
  }
  delete l.proxima;
  delete l.cancelado;
  if (permisos.length) l.deVuelta = [...new Set([...(l.deVuelta || []), ...permisos])];
  return [...(l.deVuelta || []), ...(l.permisos || [])];
}
/** El último número de vuelta que va a correr si todo sigue igual. */
export const proximaVuelta = (l: Loop) => (enVuelta(l) ? l.vuelta : l.hist.length + 1);
