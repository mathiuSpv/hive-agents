// Repos y ramas donde trabajó cada tarea, con 30 segundos de memoria.
import { emitir } from '../base/bus.ts';
import { lugarDe } from '../dominio/entornos.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { git } from '../puente/git.ts';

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
  const g = async (r: string, ...a: string[]) => {
    const x = await git({ ruta: r, distro }, a, { timeout: 15000 });
    return x.code === 0 ? x.out.trim() : '';
  };
  const { ruta, distro } = lugarDe(t),
    base = [ruta].filter(Boolean);
  let ed: string[] = [];
  try {
    ed = (await D.idx?.dirs?.(t.id)) || [];
  } catch {}
  // Las rutas de Linux que anotó un agente en WSL llegan como \home\...: en Windows no existen.
  const rutas = [...new Set([...base, ...ed.filter(r => !/^\\(?!\\)/.test(r))])].slice(0, 12),
    L: RepoTarea[] = [],
    vistos = new Set();
  for (const r of rutas) {
    try {
      const top = (await g(r, 'rev-parse', '--show-toplevel')).replace(/\//g, '\\'),
        k = top.toLowerCase();
      if (!top || vistos.has(k)) continue;
      vistos.add(k);
      const rama =
        (await g(r, 'symbolic-ref', '--short', '-q', 'HEAD')) ||
        (await g(r, 'rev-parse', '--short', 'HEAD')) ||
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
