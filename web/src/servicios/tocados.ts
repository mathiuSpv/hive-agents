// Los archivos que tocó una tarea, según lo que anotó el índice en su registro.
import { claveRuta } from '../base/rutas.ts';
import { docIdx } from '../dominio/indice.ts';
import { pasoDe, tarea } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';

const arrancaron = (L: Tarea[]) => L.filter(x => x.sesion || x.turnos);
/** Las tareas que hicieron el trabajo: ella y, si es un workflow, sus pasos. */
const quienes = (t: Tarea) => [t, ...(t.flujo?.pasos || []).map(p => tarea(p.tareaId)).filter((h): h is Tarea => !!h)];
/** Ni ella ni sus pasos llegaron a trabajar: no pudo cambiar nada. */
export const nuncaArranco = (t: Tarea) => !arrancaron(quienes(t)).length;
/** Vacío no quiere decir ninguno: lo que edita con Bash no queda anotado. */
export async function tocados(t: Tarea) {
  try {
    const R = new Set<string>();
    for (const x of t.flujo ? arrancaron(quienes(t)) : [t]) {
      await D.idx.sync([docIdx(x)]);
      const L = (await D.idx.arch(x.id)) || [];
      // De un paso que podía escribir y no anotó nada no se sabe qué cambió: entonces no se sabe de todo el workflow.
      if (!L.length && pasoDe(x)?.escribe) return new Set<string>();
      for (const r of L) R.add(claveRuta(r));
    }
    return R;
  } catch {
    return new Set<string>();
  }
}
