// En qué columna va cada tarea y si espera a la persona.
import { COLS } from './constantes.ts';
import { escDe } from './escalaciones.ts';
import { detenido, enEspera } from './loop.ts';
import { flujoVivo } from './flujo.ts';
import { hijos, pasoDe, tarea } from './tareas.ts';
import type { Columna, PasoFlujo, Tarea } from './tipos.ts';

/** El paso del workflow que espera a la persona, si hay. Los pasos no tienen tarjeta: lo tiene que decir la del workflow. */
export const pasoQueEspera = (t: Tarea): Tarea | undefined => flujoVivo(t)?.pasos.flatMap(p => (p.estado === 'curso' && tarea(p.tareaId)) || []).find(teToca);
export const teToca = (t: Tarea): boolean => {
  if (flujoVivo(t)) return !!pasoQueEspera(t);
  if (t.estado !== 'esperando') return false;
  const x = escDe(t.id);
  if (x) return x.nivel === 'vos';
  if (t.comite?.estado === 'revisando') return false;
  return !hijos(t).some(h => ['curso', 'encola', 'esperando'].includes(h.estado));
};
export function col(t: Tarea): Columna {
  const e = t.estado,
    f = flujoVivo(t);
  // Detenido hay que decidir cómo sigue.
  if (f) return f.estado === 'detenido' || teToca(t) ? 'revisar' : 'trabajando';
  if (e === 'hecha' || e === 'revisar') return e;
  if (e === 'esperando') return teToca(t) ? 'revisar' : 'trabajando';
  if (e === 'curso' || e === 'interrumpida' || (e === 'encola' && (t.sesion || t.loop?.vuelta))) return 'trabajando';
  return 'porhacer';
}
export const PASO_TXT: Record<PasoFlujo['estado'], string> = { pendiente: 'Pendiente', curso: 'Trabajando', listo: 'Listo', fallo: 'Falló' };
/** Un paso se dice por su lugar en el plan; si está en curso, por lo que hace su tarea. */
export const pasoTxt = (p: PasoFlujo, h?: Tarea) =>
  p.estado !== 'curso' || !h ? PASO_TXT[p.estado] : h.estado === 'encola' ? 'En cola' : h.estado === 'interrumpida' ? 'En pausa' : h.estado === 'esperando' ? (teToca(h) ? 'Te espera' : 'Espera respuesta') : PASO_TXT.curso;
const FLUJO_TXT = { activo: 'Trabajando', pausado: 'En pausa', detenido: 'Detenido' };
export const estadoTxt = (t: Tarea): string => {
  const f = flujoVivo(t),
    p = pasoDe(t);
  return p ? pasoTxt(p, t) : f && f.estado !== 'terminado' ? (teToca(t) ? 'Te espera un paso' : FLUJO_TXT[f.estado]) : comun(t);
};
const comun = (t: Tarea) =>
  detenido(t) ? 'En pausa' : t.estado === 'interrumpida' ? 'Interrumpida' : enEspera(t) && t.loop!.vuelta ? 'Entre vueltas' : t.estado === 'encola' ? 'En cola' : COLS.find(q => q[0] === col(t))?.[1] || '';
