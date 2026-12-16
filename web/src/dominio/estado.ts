// El estado de la app y lo que solo existe mientras corre. S se reemplaza entero al arrancar, con ponerEstado().

import { enLinux } from '../base/sistema.ts';
import { unir } from '../base/rutas.ts';
import type { Estado, Entrada, IdEntorno, Rol } from './tipos.ts';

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
/** Agentes instalados en cada entorno. */
export const roles: Rol[] = [];
export const rolesDe = (e: IdEntorno) => roles.filter(r => r.ent === e);
/** Agentes trabajando. El valor es null mientras se prepara el arranque. */
export const procs = new Map<string, Detenible | null>();
/** Actividad de cada tarea (las últimas 600 entradas). */
export const vivos = new Map<string, Entrada[]>();
/** El claude de este sistema que encontró la app. */
let claudeWin = '';
export const ponerClaudeWin = (ruta: string) => void (claudeWin = ruta);
export const claudeExe = () => S.config.claude || claudeWin || unir(home, '.local', 'bin', enLinux() ? 'claude' : 'claude.exe');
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
