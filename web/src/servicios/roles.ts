// Lee los roles del disco de cada entorno, donde los busca su Claude Code: ~/.claude/agents de la persona, .claude/agents del proyecto
// (y de las carpetas de arriba hasta la raíz del repo) y los plugins instalados (~/.claude/plugins/installed_plugins.json) y activos
// (enabledPlugins de la configuración de la persona, del proyecto, la local y la administrada). Un .md roto o un plugin mal instalado
// no rompen nada: se ignoran y se avisa una vez.
import { emitir } from '../base/bus.ts';
import { claveCarpeta, rutaLocal, unir } from '../base/rutas.ts';
import { enLinux } from '../base/sistema.ts';
import { chatSis } from '../dominio/chat.ts';
import { distroEn, entProy, lugarDe, nomEnt } from '../dominio/entornos.ts';
import { capasDe, combinarRoles, deLaPersona, leerAgente, roles, leerInstalados, leerManifiesto, pluginsActivos, ponerRoles, rolesDe, type EnPlugin } from '../dominio/roles.ts';
import { S } from '../dominio/estado.ts';
import type { IdEntorno, Proyecto, Rol, Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';

/** Hasta dónde se mira: es una lista de agentes, no un disco entero. Un ciclo de enlaces termina en MAX_CARPETAS. */
const HONDO = 5,
  MAX_MD = 200,
  MAX_CARPETAS = 60,
  ARRIBA = 20;
/** Lecturas a la vez: cada una es un llamado al puente y, en WSL, al disco de la distro. */
const A_LA_VEZ = 8;
/** Cuánto vale lo leído de un plugin: las carpetas de su instalación casi nunca cambian (cada versión tiene la suya). */
const VIGENCIA_PLUGIN = 60_000;

const avisados = new Set<string>();
/** Un aviso en el chat, una vez por sesión de la app. */
export function avisarRoles(txt: string) {
  if (avisados.has(txt)) return;
  avisados.add(txt);
  chatSis('⚠️ ' + txt);
  emitir('todo');
}
/** Al arrancar la app: los avisos vuelven a salir y nada de lo leído se reusa. */
export function olvidarLecturasRoles() {
  avisados.clear();
  plugins.clear();
  enMemoria.clear();
}

/** fn sobre cada uno, hasta A_LA_VEZ a la vez; los resultados, en el mismo orden. */
async function enParalelo<T, R>(X: T[], fn: (x: T) => Promise<R>): Promise<R[]> {
  const R: R[] = new Array(X.length);
  let i = 0;
  const uno = async () => {
    while (i < X.length) {
      const k = i++;
      R[k] = await fn(X[k]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, X.length) }, uno));
  return R;
}

const mensaje = (e: unknown) => String((e as Error)?.message || e).split('\n')[0]!;
const noEsta = (e: unknown) => mensaje(e).startsWith('ENOENT');
/** El contenido de un archivo; undefined si no existe. */
const leerSiEsta = (ruta: string) => D.fs.readFile(ruta, 'utf8').then(String, (e: unknown) => (noEsta(e) ? undefined : Promise.reject(e)));

interface Md {
  ruta: string;
  /** Las subcarpetas entre la carpeta de agentes y el archivo. */
  sub: string[];
}
/**
 * Los .md de una carpeta y sus subcarpetas (también las enlazadas, como hace Claude Code), en orden. null si la carpeta no existe;
 * undefined si no se pudo leer: ya se avisó y queda lo que había.
 */
async function mds(dir: string, visitadas?: string[]): Promise<Md[] | null | undefined> {
  const L: Md[] = [];
  let carpetas = 0;
  async function bajar(d: string, sub: string[], enlace = false): Promise<boolean | null> {
    if (++carpetas > MAX_CARPETAS) return null;
    let E;
    try {
      E = await D.fs.readdir(d);
    } catch (e) {
      // Un enlace que no es una carpeta no es nada.
      if (noEsta(e) || enlace) return null;
      avisarRoles(`No pude leer la carpeta de agentes ${d} (${mensaje(e)}): sus roles no aparecen.`);
      return false;
    }
    visitadas?.push(d);
    for (const a of [...E].sort((x, y) => (x.name < y.name ? -1 : 1))) {
      if (L.length >= MAX_MD) break;
      const md = /\.md$/i.test(a.name);
      if ((a.isFile || a.isSymbolicLink) && md) L.push({ ruta: unir(d, a.name), sub });
      else if ((a.isDirectory || a.isSymbolicLink) && sub.length < HONDO && !a.name.startsWith('.')) await bajar(unir(d, a.name), [...sub, a.name], !a.isDirectory);
    }
    return true;
  }
  const r = await bajar(dir, []);
  return r ? L : r === null ? null : undefined;
}
/** Lee los agentes y avisa los que no sirven. */
async function leerAgentes(A: Md[], base: Pick<Rol, 'ent' | 'fuente' | 'proy' | 'plugin'>, plugin?: Omit<EnPlugin, 'sub'>): Promise<Rol[]> {
  const L: Rol[] = [];
  const R = await enParalelo(A, a =>
    D.fs.readFile(a.ruta, 'utf8').then(
      s => leerAgente(String(s), a.ruta, base, plugin && { ...plugin, sub: a.sub }),
      (e: unknown) => ({ error: 'no lo pude leer (' + mensaje(e) + ')' })
    )
  );
  // Los avisos, en el orden de los archivos.
  for (const [i, r] of R.entries()) {
    if ('error' in r) avisarRoles(`El agente de ${A[i]!.ruta} no aparece como rol: ${r.error}.`);
    else if ('ok' in r) L.push(r.ok);
  }
  return L;
}

/** Cómo leer cada entorno desde HiveAgents. */
export interface Casa {
  e: IdEntorno;
  /** La carpeta personal para leer ('~' en el sistema de HiveAgents); vacía si no se sabe. */
  leer: string;
  /** La misma, escrita entera, para saber dónde dejar de subir. */
  ruta: string;
}
const enCasa = (c: Casa, ...partes: string[]) => unir(c.leer, '.claude', ...partes);
/** Una ruta que escribió Claude Code en ese entorno, como la lee HiveAgents. */
const local = (c: Casa, ruta: string) => rutaLocal(ruta, distroEn(c.e));
const mismaCarpeta = (a: string, b: string) => claveCarpeta(a) === claveCarpeta(b);

/**
 * Lo que se vio en cada carpeta de agentes: los nombres (con su archivo) y la firma de la carpeta y sus subcarpetas
 * (su fecha de modificación). Mientras la firma no cambie, un rol que no estaba (los de un equipo, como "revisor") sigue sin estar.
 */
interface Visto {
  firma: string;
  subs: string[];
  nombres: Map<string, string>;
}
const enMemoria = new Map<string, Visto>();
/** Las fechas de modificación de esas carpetas. Sacar o sumar un archivo (o una subcarpeta) cambia la de su carpeta. */
const firmaDe = (dirs: string[]) =>
  Promise.all(
    dirs.map(d =>
      D.fs.stat(d).then(
        x => String(x.mtimeMs ?? '?'),
        () => 'no'
      )
    )
  ).then(F => F.join(','));
/** Los agentes de una carpeta, y queda en memoria lo que se vio para no leerla de nuevo en cada turno. undefined si no se pudo leer. */
async function deCarpeta(dir: string, base: Pick<Rol, 'ent' | 'fuente' | 'proy'>): Promise<Rol[] | undefined> {
  const subs: string[] = [],
    A = await mds(dir, subs);
  if (A === undefined) return undefined;
  // Si sacaron la carpeta, ya no hay ninguno.
  // La firma antes de leer: si algo cambia mientras tanto, la próxima vez no coincide y se vuelve a leer.
  const firma = await firmaDe(subs.length ? subs : [dir]),
    L = await leerAgentes(A || [], base);
  enMemoria.set(dir, { firma, subs, nombres: new Map(L.map(r => [r.n, r.archivo])) });
  return L;
}
/** Los de ~/.claude/agents. */
const deUsuario = (c: Casa) => deCarpeta(enCasa(c, 'agents'), { ent: c.e, fuente: 'usuario' });

/** Lo que ya se leyó en una misma pasada (el registro y la configuración de la persona, que miran todos los proyectos). */
type Pasada = Map<string, Promise<string | undefined>>;
const leerEn = (pasada: Pasada | undefined, ruta: string) => {
  if (!pasada) return leerSiEsta(ruta);
  let p = pasada.get(ruta);
  if (!p) pasada.set(ruta, (p = leerSiEsta(ruta)));
  return p;
};
/** Una configuración de Claude Code. Si está rota se avisa y no cuenta. */
async function config(ruta: string, pasada?: Pasada) {
  try {
    const s = await leerEn(pasada, ruta);
    return s == null ? undefined : (JSON.parse(s) as unknown);
  } catch (e) {
    avisarRoles(`No pude leer ${ruta} (${e instanceof SyntaxError ? 'no es un JSON válido' : mensaje(e)}): no sé qué plugins activa y sigo sin esa configuración.`);
    return undefined;
  }
}
/** La configuración administrada (de la organización), que manda sobre las demás. */
function administrada(c: Casa) {
  if (c.e === 'windows') return enLinux() ? '/etc/claude-code/managed-settings.json' : 'C:\\Program Files\\ClaudeCode\\managed-settings.json';
  return local(c, '/etc/claude-code/managed-settings.json');
}
/** Lo leído de cada plugin, por carpeta de instalación. */
type DePlugin = { nombre: string; agentes: Rol[] } | { error: string };
const plugins = new Map<string, { t: number; p: Promise<DePlugin> }>();
/** Los agentes de un plugin instalado, sin proyecto. Se leen una vez por instalación mientras valga lo leído. */
function leerPlugin(c: Casa, id: string, dir: string): Promise<DePlugin> {
  const k = `${c.e}|${id}|${dir}`,
    ya = plugins.get(k);
  if (ya && Date.now() - ya.t < VIGENCIA_PLUGIN) return ya.p;
  const p = leerPluginYa(c, id, dir).catch((e: unknown) => ({ error: `no lo pude leer (${mensaje(e)})` }));
  plugins.set(k, { t: Date.now(), p });
  return p;
}
async function leerPluginYa(c: Casa, id: string, dir: string): Promise<DePlugin> {
  const base = { ent: c.e, fuente: 'plugin' as const, plugin: id };
  const man = leerManifiesto(await leerSiEsta(unir(dir, '.claude-plugin', 'plugin.json')), id);
  if ('error' in man) return man;
  if (man.agentes) {
    // Las rutas del manifiesto son archivos y reemplazan a la carpeta agents/.
    const A = man.agentes.flatMap(a => {
      if (/^\.\/[^\0]*\.md$/i.test(a) && !a.split('/').includes('..')) return [{ ruta: unir(dir, ...a.slice(2).split('/').filter(Boolean)), sub: [] }];
      avisarRoles(`El plugin ${id} de ${nomEnt(c.e)} nombra un agente que no se puede usar (${a}): tiene que ser un .md con una ruta que empiece con ./`);
      return [];
    });
    return { nombre: man.nombre, agentes: await leerAgentes(A, base, { nombre: man.nombre }) };
  }
  const A = await mds(unir(dir, 'agents'));
  // Sin carpeta agents/ el plugin no trae agentes, pero si no está ni su carpeta, está mal instalado.
  if (A === null && !(await D.fs.exists(dir))) return { error: `no está su carpeta (${dir})` };
  return { nombre: man.nombre, agentes: await leerAgentes(A || [], base, { nombre: man.nombre }) };
}
/** Los plugins instalados y los activos para esa carpeta (sin ella, los que activa la persona). undefined si no se pudo leer el registro. */
async function activosEn(c: Casa, carpeta?: string, pasada?: Pasada) {
  const reg = enCasa(c, 'plugins', 'installed_plugins.json');
  let texto: string | undefined;
  try {
    texto = await leerEn(pasada, reg);
  } catch (e) {
    avisarRoles(`No pude leer los plugins instalados de ${nomEnt(c.e)} en ${reg} (${mensaje(e)}): sus roles no aparecen.`);
    return undefined;
  }
  // Sin registro no hay plugins instalados.
  if (texto == null) return { reg, inst: new Map<string, string>(), ids: [] };
  const inst = leerInstalados(texto, pp => !!carpeta && mismaCarpeta(local(c, pp) || pp, carpeta));
  if (typeof inst === 'string') {
    avisarRoles(`No pude leer los plugins instalados de ${nomEnt(c.e)}: ${reg} ${inst}. Sus roles no aparecen.`);
    return undefined;
  }
  // La de la persona y la administrada son las mismas para todos los proyectos; las del proyecto, no.
  const fuentes: [string | null, boolean][] = [
    [enCasa(c, 'settings.json'), true],
    ...(carpeta ? ([[unir(carpeta, '.claude', 'settings.json'), false], [unir(carpeta, '.claude', 'settings.local.json'), false]] as [string, boolean][]) : []),
    [administrada(c), true]
  ];
  const ids = pluginsActivos(await Promise.all(fuentes.map(([f, comun]) => (f ? config(f, comun ? pasada : undefined) : undefined))));
  return { reg, inst, ids };
}
/**
 * Los agentes de los plugins instalados y activos. carpeta: la del proyecto, cuya configuración también activa o apaga plugins; sin
 * ella, los que activa la persona. Si no se pudo leer el registro de plugins, undefined: queda lo que había.
 */
async function dePlugins(c: Casa, carpeta?: string, pid?: string, pasada?: Pasada): Promise<Rol[] | undefined> {
  const act = await activosEn(c, carpeta, pasada);
  if (!act) return undefined;
  const R = await enParalelo(act.ids, async id => {
    const mal = (por: string) => avisarRoles(`El plugin ${id} de ${nomEnt(c.e)} está activo pero ${por}: sus agentes no aparecen como roles.`);
    if (!act.inst.has(id)) return mal(`no está instalado (no figura en ${act.reg})`), [];
    const dir = local(c, act.inst.get(id)!);
    if (!dir) return mal('su instalación no dice en qué carpeta está'), [];
    const r = await leerPlugin(c, id, dir);
    if ('error' in r) return mal(r.error), [];
    return r.agentes.map(a => ({ ...a, proy: pid }));
  });
  return R.flat();
}

/** Quién es cada uno en un aviso. */
function deDonde(r: Rol) {
  if (r.fuente === 'plugin') return `el del plugin ${r.plugin} (${r.archivo})`;
  if (r.fuente === 'usuario') return `el de tu carpeta personal (${r.archivo})`;
  return `el del proyecto (${r.archivo})`;
}
/** La carpeta .claude/agents de la que salió un agente del proyecto. */
const dirAgentes = (r: Rol) => r.archivo.slice(0, r.archivo.search(/[\\/]\.claude[\\/]agents[\\/]/i));
/** Avisa los nombres repetidos: queda el que usaría Claude Code. */
function avisarChoques(L: Rol[]) {
  for (const { gana, pierde } of combinarRoles(L).choques)
    avisarRoles(
      gana.fuente !== pierde.fuente
        ? `Hay dos roles ${gana.n} en ${nomEnt(gana.ent)}: uso ${deDonde(gana)} y no ${deDonde(pierde)}, como hace Claude Code (primero el proyecto, después tu carpeta personal y después los plugins).`
        : gana.fuente === 'proyecto' && dirAgentes(gana) !== dirAgentes(pierde)
          ? `Hay dos roles ${gana.n} en ${nomEnt(gana.ent)}: uso ${deDonde(gana)}, el más cercano a la carpeta de trabajo, y no ${deDonde(pierde)}, como hace Claude Code.`
          : `Hay dos roles ${gana.n} en ${nomEnt(gana.ent)}: uso ${deDonde(gana)} y no ${deDonde(pierde)}.`
    );
}

/** La carpeta de arriba; null en la raíz. */
function padre(r: string): string | null {
  const s = r.replace(/[\\/]+$/, ''),
    i = Math.max(s.lastIndexOf('/'), enLinux() ? -1 : s.lastIndexOf('\\'));
  if (i < 0) return null;
  if (enLinux()) return i === 0 ? '/' : s.slice(0, i);
  const p = s.slice(0, i);
  if (/^[a-z]:$/i.test(p)) return p + '\\';
  // \\wsl.localhost\Ubuntu es la raíz de la distro: más arriba no hay nada.
  return /^[\\/]*[^\\/]*$/.test(p) ? null : p;
}
/** Claude Code busca .claude/agents desde la carpeta de trabajo hacia arriba hasta la raíz del repo, y el más cercano gana. */
async function carpetasProyecto(c: Casa, carpeta: string): Promise<string[]> {
  const L: string[] = [];
  for (let d: string | null = carpeta, i = 0; d && i < ARRIBA; d = padre(d), i++) {
    // La carpeta personal tiene los de la persona, no los de un proyecto.
    if (c.ruta && mismaCarpeta(d, c.ruta)) break;
    L.push(unir(d, '.claude', 'agents'));
    if (await D.fs.stat(unir(d, '.git')).then(
      () => true,
      () => false
    ))
      break;
  }
  return L;
}
async function deProyecto(c: Casa, carpeta: string, pid: string): Promise<Rol[]> {
  const base = { ent: c.e, fuente: 'proyecto' as const, proy: pid };
  // Cada carpeta por su lado; quedan en orden, de la más cercana a la más lejana.
  const R = await Promise.all((await carpetasProyecto(c, carpeta)).map(async dir => (await deCarpeta(dir, base)) || []));
  return R.flat();
}

/** Los de la persona y los plugins que ella activa, en ese entorno. */
export async function cargarRolesUsuario(c: Casa, pasada?: Pasada) {
  const [u, pl] = c.leer ? await Promise.all([deUsuario(c), dePlugins(c, undefined, undefined, pasada)]) : [[], []];
  if (u) ponerRoles(c.e, 'usuario', undefined, u);
  if (pl) ponerRoles(c.e, 'plugin', undefined, pl);
  avisarChoques(deLaPersona(c.e));
}
/** Los del proyecto y los plugins que activa su configuración, leídos de su carpeta. */
export async function cargarRolesProyecto(c: Casa, p: Proyecto, pasada?: Pasada) {
  const [pr, pl] = await Promise.all([deProyecto(c, p.path, p.id), c.leer ? dePlugins(c, p.path, p.id, pasada) : []]);
  if (pr) ponerRoles(c.e, 'proyecto', p.id, pr);
  if (pl) ponerRoles(c.e, 'plugin', p.id, pl);
  avisarChoques(capasDe(c.e, p.id));
}
/** Todo lo de un entorno: lo de la persona y lo de cada proyecto que trabaja ahí. */
export async function cargarRolesEn(c: Casa) {
  const pasada: Pasada = new Map();
  await cargarRolesUsuario(c, pasada);
  await Promise.all(S.proyectos.filter(p => entProy(p) === c.e).map(p => cargarRolesProyecto(c, p, pasada)));
}
/** Para leer de nuevo lo de los plugins: pudieron sumarle agentes a uno instalado en su lugar. */
export const olvidarPlugins = () => plugins.clear();

/** Si el archivo es un agente con ese nombre. */
const esEse = (ruta: string, rol: string, base: Pick<Rol, 'ent' | 'fuente'>) =>
  D.fs.readFile(ruta, 'utf8').then(
    s => {
      const r = leerAgente(String(s), ruta, base);
      return 'ok' in r && r.ok.n === rol;
    },
    () => false
  );
/** Si en esa carpeta hay un agente con ese nombre. Solo lee los .md si la carpeta cambió desde la última vez, o para confirmar el que lo tenía. */
async function enCarpeta(dir: string, rol: string, base: Pick<Rol, 'ent' | 'fuente'>): Promise<boolean> {
  const ya = enMemoria.get(dir);
  if (ya && (await firmaDe(ya.subs.length ? ya.subs : [dir])) === ya.firma) {
    if (!ya.nombres.has(rol)) return false;
    // Pudieron cambiarle el name sin tocar la carpeta: el archivo que lo tenía se confirma.
    if (await esEse(ya.nombres.get(rol)!, rol, base)) return true;
  }
  return !!(await deCarpeta(dir, base))?.some(r => r.n === rol);
}
/** Si algún agente del proyecto (desde esa carpeta) o de la persona se llama así: Claude Code lo encontraría. */
async function enCarpetas(c: Casa, carpeta: string, rol: string): Promise<boolean> {
  const dirs: [string, Rol['fuente']][] = [...(await carpetasProyecto(c, carpeta)).map(d => [d, 'proyecto'] as [string, Rol['fuente']]), ...(c.leer ? [[enCasa(c, 'agents'), 'usuario'] as [string, Rol['fuente']]] : [])];
  for (const [d, fuente] of dirs) if (await enCarpeta(d, rol, { ent: c.e, fuente })) return true;
  return false;
}
/** Si un plugin activo en esa carpeta trae ese agente. Solo se lee el plugin que se llama como el rol, salvo que su manifiesto lo nombre distinto. */
async function enPlugins(c: Casa, carpeta: string, rol: string): Promise<boolean> {
  const act = c.leer ? await activosEn(c, carpeta) : undefined;
  if (!act) return false;
  // Solo el plugin que se llama como el rol, o el que ya lo traía (su manifiesto puede nombrarlo distinto): un rol inventado no lee ninguno.
  const pre = rol.slice(0, rol.indexOf(':')),
    nom = (id: string) => id.replace(/@[^@]*$/, ''),
    traian = new Set(roles.filter(r => r.ent === c.e && r.fuente === 'plugin' && r.n.startsWith(pre + ':')).map(r => r.plugin)),
    ids = act.ids.filter(id => act.inst.has(id) && (nom(id) === pre || traian.has(id)));
  for (const id of ids) {
    const dir = local(c, act.inst.get(id)!);
    const r = dir ? await leerPlugin(c, id, dir) : undefined;
    if (r && !('error' in r) && r.nombre === pre && r.agentes.some(a => a.n === rol)) return true;
  }
  return false;
}
/**
 * El agente con el que arranca la tarea: su rol, si Claude Code lo va a encontrar en la carpeta donde trabaja (que puede ser un
 * worktree, con los agentes y la configuración de su rama). Si no, null: trabaja como general. Avisa si era un rol que estaba.
 * Corre antes de cada turno: busca solo ese rol, sin recorrer todos los agentes ni todos los plugins.
 */
export async function agenteAlArrancar(c: Casa, t: Tarea, p: Proyecto): Promise<string | null> {
  const rol = t.rol;
  if (!rol || rol === 'general') return null;
  const habia = rolesDe(c.e, p.id).some(r => r.n === rol),
    carpeta = lugarDe(t).ruta;
  // Los nombres con ":" son de plugins; los de la persona y los del proyecto no pueden tenerlo.
  const hay = rol.includes(':') ? await enPlugins(c, carpeta, rol) : await enCarpetas(c, carpeta, rol);
  if (!hay && habia) {
    avisarRoles(`El rol ${rol} no está en ${carpeta} (${nomEnt(c.e)}), donde trabaja la tarea "${t.titulo}": Claude Code no lo encontraría, así que trabaja como general.`);
    // La lista quedó vieja (lo sacaron con la app abierta): se vuelve a leer para que el Orquestador no lo siga ofreciendo. Pasa poco.
    if (mismaCarpeta(carpeta, p.path) && entProy(p) === c.e) {
      await cargarRolesUsuario(c);
      await cargarRolesProyecto(c, p);
    }
  }
  return hay ? rol : null;
}
