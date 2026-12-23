// Los roles: los agentes de Claude Code con los que puede trabajar una tarea (claude --agent). Salen de donde los busca Claude Code:
// la carpeta .claude/agents del proyecto, ~/.claude/agents de la persona y la carpeta agents de los plugins instalados y activos.
// Si dos se llaman igual gana el del proyecto, después el de la persona y después el del plugin, como en Claude Code.
// Acá está lo que no toca el disco: cómo se lee cada archivo y qué rol vale; la lectura está en servicios/roles.ts.
import { leerEncabezado } from './encabezado.ts';
import type { FuenteRol, IdEntorno, Rol } from './tipos.ts';

/** De la que gana a la que pierde. */
export const ORDEN: readonly FuenteRol[] = ['proyecto', 'usuario', 'plugin'];
const USADOS = new Set(['name', 'description']);
/** Lo que YAML 1.2 no lee como texto, como el de Claude Code: yes, 1_000, 0b101 y las fechas sí son texto. */
const NO_TEXTO = /^(?:null|Null|NULL|~|true|True|TRUE|false|False|FALSE|[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?|0o[0-7]+|0x[\da-fA-F]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
/** El largo máximo de un name en Claude Code. */
const LARGO_NOMBRE = 256;

/** Un archivo que no es un agente para Claude Code (no tiene encabezado, o no tiene ni name ni description) es una nota: se ignora sin avisar. */
export type LecturaRol = { ok: Rol } | { error: string } | { nota: true };
/** De qué plugin es y en qué subcarpeta de agents/ está: Claude Code nombra sus agentes plugin:subcarpeta:name. */
export interface EnPlugin {
  nombre: string;
  sub: string[];
}

/** Lee un agente. En uno de un plugin, sin name vale el nombre del archivo. */
export function leerAgente(texto: string, archivo: string, base: Pick<Rol, 'ent' | 'fuente' | 'proy' | 'plugin'>, plugin?: EnPlugin): LecturaRol {
  // Claude Code distingue mayúsculas: con Name o Description no carga el agente.
  const e = leerEncabezado(texto, USADOS, { mayusculas: true });
  if ('error' in e) return e.sinEncabezado ? { nota: true } : { error: e.error };
  let nombre = (e.campos.name || '').trim();
  const d = (e.campos.description || '').trim(),
    delCampo = !!nombre;
  if (!nombre && plugin) nombre = (archivo.split(/[\\/]/).pop() || '').replace(/\.md$/i, '');
  if (!nombre && !d) return { nota: true };
  if (!nombre) return { error: 'falta name en el encabezado' };
  if (!d) return { error: 'falta description en el encabezado' };
  // Sin comillas, YAML lo lee como lista, mapa, número, booleano o nulo, y Claude Code no carga el agente.
  if (delCampo && (/^[[{]/.test(nombre) || NO_TEXTO.test(nombre)) && !/^name[ \t]*:[ \t]*["']/m.test(e.crudo)) return { error: `el name "${nombre}" no es un texto: ponelo entre comillas o cambialo` };
  if (nombre.includes(':')) return { error: `el name "${nombre}" no puede tener ":", que Claude Code reserva para los agentes de plugins` };
  if (nombre.length > LARGO_NOMBRE) return { error: `el name pasa de ${LARGO_NOMBRE} caracteres` };
  return { ok: { ...base, n: plugin ? [plugin.nombre, ...plugin.sub, nombre].join(':') : nombre, d, archivo } };
}

export interface Choque {
  gana: Rol;
  pierde: Rol;
}
/** Uno por nombre: el de más prioridad y, en la misma fuente, el primero. */
export function combinarRoles(L: Rol[]): { roles: Rol[]; choques: Choque[] } {
  const M = new Map<string, Rol>(),
    choques: Choque[] = [];
  for (const r of [...L].sort((a, b) => ORDEN.indexOf(a.fuente) - ORDEN.indexOf(b.fuente))) {
    const ya = M.get(r.n);
    if (ya) choques.push({ gana: ya, pierde: r });
    else M.set(r.n, r);
  }
  return { roles: [...M.values()], choques };
}

/** Los plugins activos (nombre@marketplace): en cada enabledPlugins, el valor de la configuración que más pesa. Van de la que menos a la que más. */
export function pluginsActivos(configs: unknown[]): string[] {
  const M = new Map<string, boolean>();
  for (const c of configs) {
    const E = (c as { enabledPlugins?: unknown } | null)?.enabledPlugins;
    if (E && typeof E === 'object' && !Array.isArray(E)) for (const [id, v] of Object.entries(E)) M.set(id, v === true);
  }
  return [...M].flatMap(([id, v]) => (v ? [id] : []));
}

/** Dónde está instalado cada plugin, según installed_plugins.json. Vacío: el registro no dice dónde. */
export function leerInstalados(texto: string, igual: (projectPath: string) => boolean): Map<string, string> | string {
  let J: unknown;
  try {
    J = JSON.parse(texto);
  } catch {
    return 'no es un JSON válido';
  }
  const P = (J as { plugins?: unknown } | null)?.plugins;
  if (!P || typeof P !== 'object' || Array.isArray(P)) return 'no tiene la lista de plugins';
  const M = new Map<string, string>();
  for (const [id, v] of Object.entries(P)) {
    // Una instalación por alcance (usuario, proyecto, local); las de versiones viejas eran una sola.
    const I = (Array.isArray(v) ? v : [v]).filter(
      (x): x is { installPath: string; scope?: unknown; projectPath?: unknown } => !!x && typeof (x as { installPath?: unknown }).installPath === 'string'
    );
    const x = I.find(x => typeof x.projectPath === 'string' && igual(x.projectPath)) || I.find(x => x.scope === 'user') || I[0];
    M.set(id, x?.installPath.trim() || '');
  }
  return M;
}

/** El manifiesto .claude-plugin/plugin.json. Sin él, el nombre sale del id. agentes: si los fija, reemplazan a la carpeta agents/. */
export function leerManifiesto(texto: string | undefined, id: string): { nombre: string; agentes?: string[] } | { error: string } {
  const porId = id.replace(/@[^@]*$/, '');
  if (texto == null) return { nombre: porId };
  let J: Record<string, unknown>;
  try {
    J = JSON.parse(texto);
  } catch {
    return { error: '.claude-plugin/plugin.json no es un JSON válido' };
  }
  if (!J || typeof J !== 'object' || Array.isArray(J)) return { error: '.claude-plugin/plugin.json no es un objeto' };
  const nombre = typeof J.name === 'string' && J.name.trim() ? J.name.trim() : porId,
    a = J.agents;
  if (a == null) return { nombre };
  const agentes = typeof a === 'string' ? [a] : Array.isArray(a) && a.every(x => typeof x === 'string') ? (a as string[]) : null;
  if (!agentes) return { error: 'en .claude-plugin/plugin.json, agents tiene que ser una ruta o una lista de rutas' };
  return { nombre, agentes };
}

/** Los roles que se leyeron: los de la persona y los de sus plugins en cada entorno, y los de cada proyecto. */
export const roles: Rol[] = [];
/** Los proyectos cuyos plugins ya se leyeron en un entorno, aunque no tengan ninguno: hasta entonces valen los de la persona. */
const conPlugins = new Set<string>();
const clavePlugins = (e: IdEntorno, pid: string) => e + '|' + pid;
/** Reemplaza lo leído de una fuente. Sin proyecto, es lo de la persona en ese entorno. */
export function ponerRoles(e: IdEntorno, fuente: FuenteRol, pid: string | undefined, L: Rol[]) {
  if (fuente === 'plugin' && pid) conPlugins.add(clavePlugins(e, pid));
  roles.splice(0, Infinity, ...roles.filter(r => r.ent !== e || r.fuente !== fuente || r.proy !== pid), ...L);
}
export function vaciarRoles() {
  roles.length = 0;
  conPlugins.clear();
}
/** Lo que vale para ese proyecto, antes de combinar: lo suyo, lo de la persona y los plugins que activa su configuración. */
export function capasDe(e: IdEntorno, pid: string): Rol[] {
  const suyos = conPlugins.has(clavePlugins(e, pid));
  return roles.filter(
    r => r.ent === e && (r.fuente === 'proyecto' ? r.proy === pid : r.fuente === 'usuario' || (suyos ? r.proy === pid : r.proy === undefined))
  );
}
/** Lo de la persona en ese entorno, antes de combinar: sus agentes y los plugins que activa ella. */
export const deLaPersona = (e: IdEntorno) => roles.filter(r => r.ent === e && r.fuente !== 'proyecto' && r.proy === undefined);
/**
 * Los roles de un proyecto en ese entorno, uno por nombre. Sin proyecto, los de la persona y sus plugins y después los de cualquier
 * proyecto de ese entorno: sirve para mostrar la descripción de un rol, no para decidir si se puede usar.
 */
export function rolesDe(e: IdEntorno, pid?: string): Rol[] {
  if (pid) return combinarRoles(capasDe(e, pid)).roles;
  const L = combinarRoles(deLaPersona(e)).roles,
    hay = new Set(L.map(r => r.n));
  for (const r of roles) if (r.ent === e && r.fuente === 'proyecto' && !hay.has(r.n)) hay.add(r.n), L.push(r);
  return L;
}
