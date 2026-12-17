// En qué columna va cada tarea y si espera a la persona.
import { COLS } from './constantes.ts';
import { escDe } from './escalaciones.ts';
import { detenido, enEspera } from './loop.ts';
import { hijos } from './tareas.ts';
import type { Columna, Tarea } from './tipos.ts';

export const teToca = (t: Tarea) => {
  if (t.estado !== 'esperando') return false;
  const x = escDe(t.id);
  if (x) return x.nivel === 'vos';
  if (t.comite?.estado === 'revisando') return false;
  return !hijos(t).some(h => ['curso', 'encola', 'esperando'].includes(h.estado));
};
export function col(t: Tarea): Columna {
  const e = t.estado;
  if (e === 'hecha' || e === 'revisar') return e;
  if (e === 'esperando') return teToca(t) ? 'revisar' : 'trabajando';
  if (e === 'curso' || e === 'interrumpida' || (e === 'encola' && (t.sesion || t.loop?.vuelta))) return 'trabajando';
  return 'porhacer';
}
export const estadoTxt = (t: Tarea) =>
  detenido(t) ? 'En pausa' : t.estado === 'interrumpida' ? 'Interrumpida' : enEspera(t) && t.loop!.vuelta ? 'Entre vueltas' : t.estado === 'encola' ? 'En cola' : COLS.find(q => q[0] === col(t))?.[1] || '';
