// Repos y ramas donde trabajó cada tarea, con 30 segundos de memoria.
import { emitir } from '../base/bus.ts';
import { proy } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { salida } from '../puente/git.ts';

interface RepoTarea {
  repo: string;
  rama: string;
}
const REPOS = new Map<string, { t: number; L: RepoTarea[] }>();
/** Lo que se sabe ahora. Si es viejo lo vuelve a buscar y avisa por el bus si cambió. */
export function reposDe(t: Tarea) {
  const c = REPOS.get(t.id);
  if (!c || Date.now() - c.t > 30000) cargarRepos(t);
  return c?.L || [];
}
async function cargarRepos(t: Tarea) {
  REPOS.set(t.id, { t: Date.now(), L: REPOS.get(t.id)?.L || [] });
  const g = (c: string) => salida(c, { timeout: 15000 });
  const p = proy(t.proyectoId),
    base = [t.worktree || p?.path].filter(Boolean);
  let ed: string[] = [];
  try {
    ed = (await D.idx?.dirs?.(t.id)) || [];
  } catch {}
  const rutas = [...new Set([...base, ...ed])].slice(0, 12),
    L: RepoTarea[] = [],
    vistos = new Set();
  for (const r of rutas) {
    try {
      const top = (await g(`git -C "${r}" rev-parse --show-toplevel`)).replace(/\//g, '\\'),
        k = top.toLowerCase();
      if (!top || vistos.has(k)) continue;
      vistos.add(k);
      const rama =
        (await g(`git -C "${r}" symbolic-ref --short -q HEAD`).catch(() => '')) ||
        (await g(`git -C "${r}" rev-parse --short HEAD`).catch(() => '')) ||
        '?';
      L.push({
        repo: top
          .replace(/[\\]+$/, '')
          .split('\\')
          .pop()!,
        rama
      });
    } catch {}
  }
  const ant = JSON.stringify(REPOS.get(t.id)?.L || []);
  REPOS.set(t.id, { t: Date.now(), L });
  if (ant !== JSON.stringify(L)) emitir('repos', t.id);
}
