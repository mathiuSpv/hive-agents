// El estado de la app y lo que solo existe mientras corre. S se reemplaza entero al arrancar, con ponerEstado().

import type { Estado, Entrada, Rol } from './tipos.ts';

/** Proceso de un agente, visto desde acá: solo hace falta saber que está y poder cortarlo. */
interface Detenible {
  kill(): Promise<unknown>;
}

export const base = (): Estado => ({
  version: 1,
  config: {
    claude: '',
    mEmp: 'sonnet',
    mPm: 'opus',
    modo: 'acceptEdits',
    orqConfirma: false,
    permisos: 'Bash(git status *)\nBash(git diff *)\nBash(git log *)\nBash(git branch *)'
  },
  proyectos: [],
  tareas: [],
  esc: [],
  uso: null
});
export let home = '';
export let S = base();
export const roles: Rol[] = [];
/** Agentes trabajando. El valor es null mientras se prepara el arranque. */
export const procs = new Map<string, Detenible | null>();
/** Actividad de cada tarea (las últimas 600 entradas). */
export const vivos = new Map<string, Entrada[]>();
export const claudeExe = () => S.config.claude || `${home}\\.local\\bin\\claude.exe`;
export const permBase = () =>
  S.config.permisos
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean);
export function ponerHome(h: string) {
  home = h;
}
export function ponerEstado(e: Estado) {
  S = e;
}
