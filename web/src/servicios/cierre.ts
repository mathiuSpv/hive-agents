// Cierre de una tarea: qué falta en git (commit, push, PR) y marcarla hecha.
import { emitir } from '../base/bus.ts';
import { feed } from '../dominio/chat.ts';
import { RAMA_BASE } from '../dominio/constantes.ts';
import { docIdx } from '../dominio/indice.ts';
import { proy } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { salida, salidaCruda } from '../puente/git.ts';
import { guardar } from './guardado.ts';

/** Lo que le falta a una tarea para quedar cerrada, como verbos (items) y en detalle (det). */
export interface Pendiente {
  items: string[];
  det: string[];
  rama: string;
  cwd: string;
}
/** null si no corresponde mirar git. Sin worktree solo cuenta los archivos que tocó la tarea. */
export async function pendGit(t: Tarea): Promise<Pendiente | null> {
  if (!t || t.jefeId) return null;
  const p = proy(t.proyectoId),
    cwd = t.worktree || p?.path;
  if (!cwd) return null;
  try {
    if ((await salida(`git -C "${cwd}" rev-parse --is-inside-work-tree`)) !== 'true') return null;
  } catch {
    return null;
  }
  const items: string[] = [],
    det: string[] = [];
  let rama = '',
    remoto = '';
  try {
    rama = await salida(`git -C "${cwd}" rev-parse --abbrev-ref HEAD`);
  } catch {}
  try {
    remoto = await salida(`git -C "${cwd}" remote get-url origin`);
  } catch {}
  const top = t.worktree ? '' : await salida(`git -C "${cwd}" rev-parse --show-toplevel`).catch(() => '');
  let mias = null;
  if (!t.worktree) {
    try {
      await D.idx?.sync([docIdx(t)]);
      mias = new Set(((await D.idx.arch(t.id)) || []).map(r => r.toLowerCase()));
    } catch {
      mias = new Set();
    }
    if (!mias.size) return { items: [], det: [], rama: '', cwd };
  }
  const rutaDe = (l: string) => {
    let r = l.slice(3).replace(/^"|"$/g, '');
    if (r.includes(' -> ')) r = r.split(' -> ').pop()!;
    return (top + '/' + r).replace(/\//g, '\\').toLowerCase();
  };
  const sucios = (await salidaCruda(`git -c core.quotepath=off -C "${cwd}" status --porcelain${mias ? ' -uall' : ''}`).catch(() => ''))
    .split(/\r?\n/)
    .filter(Boolean)
    .filter(l => !mias || mias.has(rutaDe(l))).length;
  if (sucios) {
    items.push('commitear');
    det.push(`${sucios} archivo${sucios > 1 ? 's' : ''} sin commitear`);
  }
  const desde = new Date(t.creada || 0).toISOString(),
    propios = Number(await salida(`git -C "${cwd}" rev-list --count --since="${desde}" HEAD`).catch(() => '0')) || 0;
  if (remoto && rama && rama !== 'HEAD') {
    let sinPush = null;
    try {
      sinPush = Number(await salida(`git -C "${cwd}" rev-list --count @{u}..HEAD`));
    } catch {}
    if (sinPush == null) {
      if (propios || sucios) {
        items.push('pushear');
        det.push(`la rama ${rama} no está publicada`);
      }
    } else if (sinPush || sucios) {
      if (sinPush) det.push(`${sinPush} commit${sinPush > 1 ? 's' : ''} sin pushear`);
      items.push('pushear');
    }
    if (!RAMA_BASE.test(rama) && (propios || sucios)) {
      let pr = null;
      if (/github\.com/i.test(remoto))
        pr = await salida(`gh pr list --head "${rama}" --state all --json number --jq length`, { cwd }).then(
          x => Number(x) > 0,
          () => null
        );
      else if (/dev\.azure\.com|visualstudio\.com/i.test(remoto))
        pr = await salida(`az repos pr list --source-branch "${rama}" --status all --top 1 --detect true --query length(@) -o tsv`, {
          cwd,
          timeout: 30000
        }).then(
          x => Number(x) > 0,
          () => null
        );
      if (pr == null) {
        try {
          await D.idx?.sync([docIdx(t)]);
          pr = (await D.idx.refs(t.id)).some(r => r[0] === 'pr');
        } catch {
          pr = false;
        }
      }
      if (!pr) {
        items.push('armar el PR');
        det.push(`sin PR desde ${rama}`);
      }
    }
  }
  return { items, det, rama, cwd };
}
export function marcarHecha(t: Tarea) {
  t.estado = 'hecha';
  t.act = Date.now();
  t.cierre = false;
  feed(t, 'ok', 'Marcada hecha.');
  guardar();
  emitir('todo');
  emitir('planificar');
}
