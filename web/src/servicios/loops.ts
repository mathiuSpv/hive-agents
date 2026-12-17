// Lo que se le puede hacer a un loop desde el chat o desde su tarjeta. Cada función devuelve '' o por qué no se pudo.
import { emitir } from '../base/bus.ts';
import { feed } from '../dominio/chat.ts';
import { cerrarEsc, escDe } from '../dominio/escalaciones.ts';
import { procs, S } from '../dominio/estado.ts';
import { frenoUso } from '../dominio/limites.ts';
import { detenido, enEspera, enVuelta, leerLimites, loopVivo, MINUTO, pausar, proximaVuelta, terminar, type Limites } from '../dominio/loop.ts';
import { cancelarPermisos, descendientes, encolar, hijos } from '../dominio/tareas.ts';
import type { Loop, Tarea } from '../dominio/tipos.ts';
import { detener } from './agentes.ts';
import { guardar } from './guardado.ts';
import { cerrarEquipo } from './vueltas.ts';

const NO_ES = 'Esa tarea no tiene un loop en marcha.';
function listo() {
  guardar();
  emitir('todo');
  emitir('planificar');
  return '';
}
export function pausarLoop(t?: Tarea | null) {
  const l = loopVivo(t);
  if (!t || !l) return NO_ES;
  if (l.estado === 'pausado') return 'Ya está en pausa.';
  pausar(t);
  feed(t, 'wt', enVuelta(l) ? 'Loop en pausa: termina la vuelta en curso y no sigue.' : 'Loop en pausa.');
  return listo();
}
export function reanudarLoop(t?: Tarea | null) {
  const l = loopVivo(t);
  if (!t || !l) return NO_ES;
  if (l.estado === 'activo') return 'No está en pausa.';
  const quieto = detenido(t);
  l.estado = 'activo';
  delete l.motivo;
  delete l.cancelado;
  l.sinAvance = l.fallas = 0;
  if (quieto) {
    if (enVuelta(l)) for (const h of descendientes(t)) if (h.estado === 'interrumpida') encolar(h);
    // La vuelta que se detuvo sigue donde estaba. Si esperaba algo, lo sigue esperando.
    const espera =
      enVuelta(l) &&
      (escDe(t.id) || (S.logins || []).some(x => x.estado === 'abierta' && x.tareas.includes(t.id)) || hijos(t).some(h => ['curso', 'encola', 'esperando'].includes(h.estado)));
    if (espera && !t.mensaje) {
      t.estado = 'esperando';
      t.error = null;
    } else encolar(t);
  }
  feed(t, 'on', 'Loop reanudado.');
  return listo();
}
/** Detiene la vuelta en curso y termina el loop. La tarea queda para revisar, con lo que haya hecho. */
export function cortarLoop(t?: Tarea | null) {
  const l = loopVivo(t);
  if (!t || !l) return NO_ES;
  const abierta = enVuelta(l);
  terminar(t, abierta ? `Lo cortaste en la vuelta ${l.vuelta}.` : `Lo cortaste después de ${l.hist.length} ${l.hist.length === 1 ? 'vuelta' : 'vueltas'}.`);
  cerrarEquipo(t);
  const x = escDe(t.id);
  if (x) cerrarEsc(x, '(loop cortado)', 'sistema');
  cancelarPermisos(t);
  t.mensaje = null;
  t.bandeja = [];
  t.error = null;
  feed(t, 'wt', 'Loop cortado.');
  if (procs.get(t.id)) {
    t._cortado = true;
    detener(t);
  } else t.estado = 'revisar';
  t.act = Date.now();
  return listo();
}
/** Adelanta la próxima vuelta. Con una ya en marcha no hace nada: nunca hay dos. */
export function ahoraLoop(t?: Tarea | null) {
  const l = loopVivo(t);
  if (!t || !l) return NO_ES;
  if (l.estado === 'pausado') return 'Está en pausa: reanudalo.';
  if (!enEspera(t) || procs.has(t.id)) return 'Ya hay una vuelta en marcha.';
  delete l.proxima;
  listo();
  return frenoUso() ? 'Arranca cuando baje el uso del plan: está en 75% o más.' : '';
}
/** Si subirlos gasta más que lo aprobado: más vueltas, o más seguidas. */
export const subeLimites = (l: Loop, x: Limites) => (x.max || 0) > l.max || (x.cadaMin || Infinity) < (l.cadaMin || 0);
/** Los límites nuevos, o por qué no se pueden poner. */
export function limitesDe(t: Tarea | null | undefined, a: { max_vueltas?: unknown; cada_min?: unknown }): Limites | string {
  const l = loopVivo(t);
  if (!l) return NO_ES;
  const x = leerLimites(a);
  if (typeof x === 'string') return x;
  if (x.max == null && x.cadaMin == null) return 'Falta el máximo de vueltas o el intervalo.';
  if (x.cadaMin != null && l.ritmo !== 'intervalo') return 'Ese loop va una vuelta detrás de otra: no tiene intervalo.';
  if (x.max != null && x.max < proximaVuelta(l)) return `Ya va por la vuelta ${proximaVuelta(l)}: para terminarlo, cortalo.`;
  return x;
}
export function ponerLimites(t: Tarea, x: Limites) {
  const l = loopVivo(t)!;
  if (x.max != null) l.max = x.max;
  if (x.cadaMin != null) {
    l.cadaMin = x.cadaMin;
    const ult = l.hist.at(-1);
    if (l.proxima && ult) l.proxima = ult.t + x.cadaMin * MINUTO;
  }
  feed(t, 'on', `Loop: hasta ${l.max} vueltas${l.cadaMin ? `, cada ${l.cadaMin} min` : ''}.`);
  return listo();
}
export function quitarPermisoLoop(t: Tarea | null | undefined, i: number) {
  const l = loopVivo(t);
  const [p] = l?.permisos?.splice(i, 1) || [];
  // Tampoco sigue valiendo en lo que queda de esta.
  if (l?.deVuelta) l.deVuelta = l.deVuelta.filter(x => x !== p);
  if (t && p) feed(t, 'wt', 'Quitaste el permiso para todas las vueltas: ' + p);
}
