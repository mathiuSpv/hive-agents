// El worktree de una tarea con ticket: su carpeta y su rama, al lado del repo.
import { unir } from '../base/rutas.ts';
import { enLinux } from '../base/sistema.ts';
import { distroEn, lugarProy } from '../dominio/entornos.ts';
import type { Proyecto, Tarea } from '../dominio/tipos.ts';
import { nuevoWorktree } from '../puente/git.ts';

/** La rama y la carpeta del worktree de la tarea, con su ticket y su título. */
export function nombreWt(t: Tarea) {
  const n = String(t.ticket || '').replace(/\D/g, '');
  if (!n) throw new Error('falta el número de ticket');
  const slug = t.titulo
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
  return { rama: `feature/${n}-${slug}`, dir: `${n}-${slug}` };
}
export async function crearWt(t: Tarea, p: Proyecto) {
  const { rama, dir: nom } = nombreWt(t),
    dir = unir(p.path.replace(enLinux() ? /\/+$/ : /[\\/]+$/, '') + '.wt', nom);
  await nuevoWorktree({ ...lugarProy(p), distro: distroEn(t.entorno || 'windows') }, dir, rama);
  t.worktree = dir;
  t.rama = rama;
}
