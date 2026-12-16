// Comandos de git y de las CLI de GitHub y Azure.
import type { OpcionesExec } from './contrato.ts';
import { D } from './escritorio.ts';

/** Lo que escribió el comando, sin recortar: en git status el primer espacio importa. Corta a los 20 s. */
export const salidaCruda = async (comando: string, o: OpcionesExec = {}) =>
  String((await D.childProcess.exec(comando, { timeout: 20000, ...o })).stdout || '');
export const salida = async (comando: string, o?: OpcionesExec) => (await salidaCruda(comando, o)).trim();

export async function nuevoWorktree(repo: string, dir: string, rama: string) {
  const r = await D.childProcess.exec(`git -C "${repo}" worktree add "${dir}" -b "${rama}"`, { timeout: 60000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || '').trim().slice(-300));
}
