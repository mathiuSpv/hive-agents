// Cierre de una tarea: qué falta en git (commit, push, PR) y marcarla hecha.
import { emitir } from '../base/bus.ts';
import { claveRuta, type Lugar } from '../base/rutas.ts';
import { feed } from '../dominio/chat.ts';
import { RAMA_BASE } from '../dominio/constantes.ts';
import { lugarDe } from '../dominio/entornos.ts';
import { docIdx } from '../dominio/indice.ts';
import { loopVivo, terminar } from '../dominio/loop.ts';
import { soltarPermisos } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { contarPr, esRepo, git, gitOk } from '../puente/git.ts';
import { avisar } from './avisos.ts';
import { guardar } from './guardado.ts';
import { cerrarFlujo } from './flujos.ts';
import { nuncaArranco, tocados } from './tocados.ts';
import { cerrarEquipo } from './vueltas.ts';

/** Lo que le falta a una tarea para quedar cerrada, como verbos (items) y en detalle (det). */
export interface Pendiente {
  items: string[];
  det: string[];
  rama: string;
  /** Por qué no se pudo revisar git. Con esto, items vacío no quiere decir que no falte nada. */
  falla?: string;
}
/** null si no corresponde mirar git: es parte de un equipo, no tiene carpeta o la carpeta no es un repo. */
export async function pendGit(t: Tarea): Promise<Pendiente | null> {
  if (!t || t.jefeId) return null;
  const lugar = lugarDe(t);
  if (!lugar.ruta) return null;
  try {
    return (await esRepo(lugar)) ? await revisarRepo(t, lugar) : null;
  } catch (e) {
    return { items: [], det: [], rama: '', falla: (e as Error).message };
  }
}
const plural = (n: number, s: string) => `${n} ${s}${n > 1 ? 's' : ''}`;
/**
 * Sin worktree, la carpeta se comparte: cuenta los archivos que tocó la tarea o, si no se sabe cuáles son, todos. En un workflow, todos: sus
 * pasos, también los de lectura, pueden cambiar archivos con comandos sin que quede anotado.
 */
async function cambios(t: Tarea, lugar: Lugar) {
  const mias = t.worktree || t.flujo ? null : await tocados(t);
  // Una tarea que nunca arrancó no pudo cambiar nada.
  if ((t.flujo || (mias && !mias.size)) && nuncaArranco(t)) return { n: 0, det: '' };
  const top = mias?.size ? (await gitOk(lugar, ['rev-parse', '--show-toplevel'])).trim() : '';
  const rutaDe = (l: string) => {
    let r = l.slice(3).replace(/^"|"$/g, '');
    if (r.includes(' -> ')) r = r.split(' -> ').pop()!.replace(/^"/, '');
    // Entre comillas, git escapa las que tenga el nombre y las barras invertidas. En Windows no puede tenerlas.
    if (l.endsWith('"')) r = r.replace(/\\(["\\])/g, '$1');
    return claveRuta(top + '/' + r);
  };
  const L = (await gitOk(lugar, ['-c', 'core.quotepath=off', 'status', '--porcelain', ...(mias ? ['-uall'] : [])])).split(/\r?\n/).filter(Boolean);
  const n = mias?.size ? L.filter(l => mias.has(rutaDe(l))).length : L.length,
    otros = L.length - n;
  return {
    n,
    det:
      plural(n, 'archivo') +
      ' sin commitear' +
      (t.flujo && !t.worktree ? ' en el repo (de un workflow cuento todos)' : mias && !mias.size ? ' en el repo (no sé cuáles son de esta tarea)' : otros ? ` (y ${otros} más en el repo que no figuran como de esta tarea)` : '')
  };
}
async function revisarRepo(t: Tarea, lugar: Lugar): Promise<Pendiente> {
  const items: string[] = [],
    det: string[] = [];
  // Estos fallan sin que sea un problema: un repo sin commits, sin origin o con la rama sin publicar.
  const opcional = async (...a: string[]) => {
    const r = await git(lugar, a);
    return r.code === 0 ? r.out.trim() : '';
  };
  const rama = await opcional('rev-parse', '--abbrev-ref', 'HEAD'),
    remoto = await opcional('remote', 'get-url', 'origin'),
    sucios = await cambios(t, lugar);
  if (sucios.n) {
    items.push('commitear');
    det.push(sucios.det);
  }
  const propios = Number(await opcional('rev-list', '--count', `--since=${new Date(t.creada || 0).toISOString()}`, 'HEAD'));
  if (!remoto || !rama || rama === 'HEAD') return { items, det, rama };
  const sinPush = await opcional('rev-list', '--count', '@{u}..HEAD');
  if (!sinPush) {
    if (propios || sucios.n) {
      items.push('pushear');
      det.push(`la rama ${rama} no está publicada`);
    }
  } else if (Number(sinPush) || sucios.n) {
    if (Number(sinPush)) det.push(`${plural(Number(sinPush), 'commit')} sin pushear`);
    items.push('pushear');
  }
  if (!RAMA_BASE.test(rama) && (propios || sucios.n)) {
    const pr = await contarPr(lugar, remoto, rama);
    if (!pr && !(pr == null && (await anotoPr(t)))) {
      items.push('armar el PR');
      det.push(pr == null ? `no pude ver si hay PR desde ${rama}` : `sin PR desde ${rama}`);
    }
  }
  return { items, det, rama };
}
/** El índice vio un PR en lo que escribió la tarea. */
async function anotoPr(t: Tarea) {
  try {
    await D.idx.sync([docIdx(t)]);
    return (await D.idx.refs(t.id)).some(r => r[0] === 'pr');
  } catch {
    return false;
  }
}
/** Lo que falta, en una frase para la persona; '' si no falta nada. */
export const faltaDe = (f: Pendiente | null) => (f?.falla ? `No pude revisar git: ${f.falla}` : f?.items.length ? `Falta ${f.items.join(', ')}: ${f.det.join(', ')}` : '');
/**
 * Marca hecha la tarea si no falta nada. Si falta algo o no se pudo saber, no la marca: le avisa a la persona con una
 * notificación, le pregunta en la app y devuelve lo que encontró. Falla si mientras tanto volvió a trabajar.
 */
export async function cerrar(t: Tarea): Promise<Pendiente | null> {
  const antes = t.estado,
    f = await pendGit(t),
    falta = faltaDe(f);
  if (t.estado !== antes && (t.estado === 'encola' || t.estado === 'curso')) throw new Error('No la marqué hecha: volvió a trabajar mientras revisaba git.');
  if (!f || !falta) {
    marcarHecha(t);
    return null;
  }
  avisar(`${t.titulo}. ${falta}`, t.id);
  emitir('cierrePendiente', t.id, f);
  return f;
}
export function marcarHecha(t: Tarea) {
  if (loopVivo(t)) cerrarEquipo(t);
  cerrarFlujo(t, 'La marcaron hecha.');
  terminar(t, 'La marcaron hecha.');
  if (t.permisosTurno?.length) soltarPermisos(t);
  t.estado = 'hecha';
  t.act = Date.now();
  t.cierre = false;
  feed(t, 'ok', 'Marcada hecha.');
  guardar();
  emitir('todo');
  emitir('planificar');
}
