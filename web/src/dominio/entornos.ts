// Dónde corren claude y git: en el sistema de HiveAgents o, en Windows, también en una distro de WSL. Cada proyecto tiene su entorno; el general es el del
// Orquestador y el de lo que no es de ningún proyecto.
import { rutaEn, type Lugar } from '../base/rutas.ts';
import { nomSistema } from '../base/sistema.ts';
import { S, home } from './estado.ts';
import type { IdEntorno, Proyecto, Tarea } from './tipos.ts';
import { proy } from './tareas.ts';

/** Lo que se encontró en un entorno. Vacío: no está. */
export interface Detectado {
  claude: string;
  git: string;
  home: string;
  /** La carpeta personal vista desde HiveAgents. */
  casa: string;
  falla: string;
}
/** Las distros instaladas, con la predeterminada primero. */
export const distros: string[] = [];
/** Solo los entornos que ya se miraron. */
export const detectados = new Map<IdEntorno, Detectado>();

export const distroEn = (e: IdEntorno) => (e === 'windows' ? '' : e.slice(4));
export const enDistro = (distro: string): IdEntorno => (distro ? `wsl:${distro}` : 'windows');
export const nomEnt = (e: IdEntorno) => (e === 'windows' ? nomSistema() : `${distroEn(e)} (WSL)`);
/** Entiende "windows" (o "linux"), "wsl:Ubuntu" o "Ubuntu". undefined si no es un entorno de esta máquina. */
export function leerEnt(v: unknown): IdEntorno | undefined {
  const s = String(v || '')
    .trim()
    .replace(/^wsl:/i, '');
  if (s.toLowerCase() === nomSistema().toLowerCase()) return 'windows';
  const d = distros.find(x => x.toLowerCase() === s.toLowerCase()) || (/^wsl$/i.test(s) ? distros[0] : undefined);
  return d ? enDistro(d) : undefined;
}
export const entGeneral = (): IdEntorno => S.config.entorno || 'windows';
export const entProy = (p?: Pick<Proyecto, 'entorno'> | null): IdEntorno => p?.entorno || 'windows';
/** Una tarea que ya arrancó sigue donde está su sesión, aunque el proyecto cambie de entorno. */
export const entDe = (t: Tarea): IdEntorno => ((t.sesion || t.worktree) && t.entorno) || entProy(proy(t.proyectoId));
export const lugarDe = (t: Tarea): Lugar => ({ ruta: t.worktree || proy(t.proyectoId).path, distro: distroEn(entDe(t)) });
export const lugarProy = (p: Proyecto): Lugar => ({ ruta: p.path, distro: distroEn(entProy(p)) });
export const lugarGeneral = (): Lugar => {
  const distro = distroEn(entGeneral());
  return { ruta: distro ? '~' : home, distro };
};
/** La carpeta personal del entorno, vista desde HiveAgents. undefined si todavía no se miró. */
export const casaDe = (e: IdEntorno) => (e === 'windows' ? home : detectados.get(e)?.casa || undefined);
/** Cómo escribirle a un agente una ruta que HiveAgents tiene en la forma de su sistema. */
export const rutaPara = (distro: string, ruta: string) => (distro && rutaEn('linux', ruta, distro)) || ruta;
/** Si el entorno puede trabajar en esa carpeta: lo que está en una distro no se ve desde otra. */
export const sirve = (e: IdEntorno, ruta: string) => e === 'windows' || rutaEn('linux', ruta, distroEn(e)) != null;

/** Lo que necesita saber un claude que corre en WSL. Vacío si corre en el mismo sistema que HiveAgents. */
export function notaEntorno(e: IdEntorno) {
  const d = distroEn(e);
  if (!d) return '';
  return `\n\nEntorno: corrés dentro de WSL (distro ${d}, Linux) y HiveAgents corre en Windows. En tus herramientas usá rutas de Linux: C:\\carpeta\\archivo es /mnt/c/carpeta/archivo y \\\\wsl.localhost\\${d}\\home\\x es /home/x. Cuando le devolvés una ruta a HiveAgents (en un bloque o en una acción) escribila absoluta y en formato de Linux, tal como la ves: HiveAgents la convierte. No uses ~ ni rutas relativas ahí. La carpeta personal de Windows es ${rutaPara(d, home)}. Las sesiones de navegador que guarda HiveAgents están cifradas por Windows y no sirven en un navegador de Linux: no pidas un login para usarlas desde acá; si no hay otra forma, escalalo.`;
}
