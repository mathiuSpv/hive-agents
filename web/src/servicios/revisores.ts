// Lee los revisores del comité que la persona escribió en .md: los suyos, de la carpeta personal de cada entorno (como los roles de
// ~/.claude/agents), y los de cada proyecto. Un archivo que no sirve no rompe nada: se ignora, sigue el que había y se avisa una vez.
//
// Los del proyecto los puede escribir la tarea que se revisa, así que no se leen del disco cuando revisa el comité: al arrancar por primera
// vez, antes de que su agente pueda tocar nada, se copian de git (del commit de ese momento) a la tarea, y el comité usa esa copia. Lo
// que cambió después, en el disco o en commits nuevos, no cuenta y se avisa. Sin repo o sin commit, el proyecto no aporta revisores.
import { emitir } from '../base/bus.ts';
import { nombreDe, unir, type Lugar } from '../base/rutas.ts';
import { chatSis } from '../dominio/chat.ts';
import { entProy, lugarDe, lugarProy } from '../dominio/entornos.ts';
import { CARPETA_REV, FABRICA, claveProyecto, claveUsuario, leerRevisor, ponerLeidos, type Capa, type Leido } from '../dominio/revisores.ts';
import { hijos, jefeDe, proy } from '../dominio/tareas.ts';
import type { ArchivoRevisor, IdEntorno, Proyecto, Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { esRepo, git } from '../puente/git.ts';
import { detectar, enUso } from './entornos.ts';

const avisados = new Set<string>();
/** Un aviso en el chat, una vez por sesión. */
export function avisarRevisores(txt: string) {
  if (avisados.has(txt)) return;
  avisados.add(txt);
  chatSis('⚠️ ' + txt);
  emitir('todo');
}
const esMd = (n: string) => /\.md$/i.test(n);
/** Lee y valida los .md, por nombre de archivo. Los que no sirven se avisan y no cuentan. */
async function leerTodos(dir: string, capa: Capa, A: { name: string; leer: () => Promise<string> }[]): Promise<Leido[]> {
  const L: Leido[] = [];
  for (const a of A.filter(a => esMd(a.name)).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const archivo = unir(dir, a.name);
    const r = await a.leer().then(
      s => leerRevisor(s, archivo, capa),
      (e: Error) => ({ error: 'no lo pude leer (' + e.message + ')' })
    );
    if ('error' in r) {
      const n = ('nombre' in r && r.nombre) || a.name.slice(0, -3).toLowerCase(),
        sigue = capa === 'proyecto' ? ' Sigue el que había sin este archivo.' : FABRICA.some(f => f.nombre === n) ? ` Sigue el de fábrica (${n}).` : '';
      avisarRevisores(`El revisor del comité de ${archivo} no se usa: ${r.error}.${sigue}`);
      continue;
    }
    const ya = L.findIndex(x => x.nombre === r.ok.nombre);
    if (ya >= 0) {
      avisarRevisores(`En ${dir} hay dos revisores del comité con name ${r.ok.nombre}: uso ${a.name} y no ${nombreDe(L[ya]!.archivo)}.`);
      L.splice(ya, 1);
    }
    L.push(r.ok);
  }
  return L;
}
/** Los .md de una carpeta del disco. Si la carpeta no existe no hay ninguno; si no se pudo leer, undefined: queda lo que había. */
async function leerCarpeta(dir: string, capa: Capa): Promise<Leido[] | undefined> {
  let E;
  try {
    E = await D.fs.readdir(dir);
  } catch (e) {
    const m = String((e as Error)?.message || e);
    if (m.startsWith('ENOENT')) return [];
    avisarRevisores(`No pude leer la carpeta de revisores del comité ${dir} (${m}): sigo con lo que había leído antes.`);
    return undefined;
  }
  return leerTodos(
    dir,
    capa,
    E.filter(a => a.isFile || a.isSymbolicLink).map(a => ({ name: a.name, leer: () => D.fs.readFile(unir(dir, a.name), 'utf8') }))
  );
}
/** Los de la persona en un entorno: en su carpeta personal de ese entorno. */
export async function cargarRevisoresUsuario(e: IdEntorno) {
  const casa = e === 'windows' ? '~' : (await detectar(e)).casa;
  const L = casa ? await leerCarpeta(unir(casa, ...CARPETA_REV.split('/')), 'usuario') : [];
  if (L) ponerLeidos(claveUsuario(e), L);
}
/** Vuelve a leer los de la persona: en el entorno del proyecto o, sin proyecto, en todos los entornos en uso. Nunca falla. */
export async function cargarRevisores(p?: Proyecto | null) {
  try {
    await Promise.all((p ? [entProy(p)] : enUso()).map(cargarRevisoresUsuario));
  } catch {}
}

/** git sin los reemplazos de objetos (git replace), que dejarían mostrar otro contenido en lugar del de un commit. */
const gitFiel = (lugar: Lugar, args: string[]) => git(lugar, ['--no-replace-objects', ...args]);
/** Hasta cuántos revisores y de qué tamaño se copian del proyecto. */
const COPIA_MAX = 40,
  TEXTO_MAX = 64 * 1024;
const corto = (rev: string) => rev.slice(0, 10);
const errorDe = (e: unknown) => String((e as Error)?.message || e).split('\n')[0]!;

/** El commit actual y los .md de la carpeta de revisores en él. Sin commit (o si git falla), rev vacío. */
async function copiar(lugar: Lugar): Promise<{ rev: string; archivos: ArchivoRevisor[]; fuera: string[] }> {
  const h = await gitFiel(lugar, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
  // 1: es un repo sin commits. Si no es un repo, el comité avisa cuando hay revisores en la carpeta.
  if (h.code !== 0 && h.code !== 1 && !/not a git repository/i.test(h.err)) throw new Error(h.err || `git salió con ${h.code}`);
  const rev = h.code === 0 ? h.out.trim() : '';
  if (!/^[0-9a-f]{40,64}$/.test(rev)) return { rev: '', archivos: [], fuera: [] };
  const ls = await gitFiel(lugar, ['ls-tree', '-z', rev, '--', CARPETA_REV + '/']);
  if (ls.code !== 0) throw new Error(ls.err || 'git ls-tree falló');
  // <modo> <tipo> <objeto>\t<ruta>, relativa a la carpeta del proyecto. Los enlaces (120000) no: su contenido es el destino.
  const rutas = ls.out
    .split('\0')
    .map(l => /^(\d+) blob \S+\t(.+)$/.exec(l))
    .flatMap(m => (m && m[1] !== '120000' && esMd(m[2]!) && !m[2]!.slice(CARPETA_REV.length + 1).includes('/') ? [m[2]!] : []));
  const archivos: ArchivoRevisor[] = [],
    fuera = rutas.slice(COPIA_MAX).map(r => r.slice(CARPETA_REV.length + 1));
  for (const ruta of rutas.slice(0, COPIA_MAX)) {
    const r = await gitFiel(lugar, ['show', `${rev}:./${ruta}`]);
    if (r.code !== 0) throw new Error(r.err || 'git show falló');
    const name = ruta.slice(CARPETA_REV.length + 1);
    if (r.out.length <= TEXTO_MAX) archivos.push({ name, texto: r.out });
    else fuera.push(name);
  }
  return { rev, archivos, fuera };
}
/** La tarea que revisa el comité: la de más arriba del equipo (o el contenedor del workflow). */
function raiz(t: Tarea) {
  let r = t;
  for (let i = 0, j = jefeDe(r); j && i < 20; i++, j = jefeDe(r)) r = j;
  return r;
}
const anotando = new Map<string, Promise<void>>();
/**
 * Al arrancar, antes de que el agente pueda tocar nada: si la tarea que la revisará todavía no tiene la copia de los revisores del
 * proyecto, la hace ahora. Queda anotado siempre, aunque no haya commit ('-'), para no copiarlos más tarde, cuando ya pudieron
 * cambiar. Una que arrancó con una versión anterior (ya tiene sesión) no se anota: el comité no usa los del proyecto y avisa.
 */
export function anotarBase(t: Tarea): Promise<void> {
  const r = raiz(t);
  if (r.revBase !== undefined) return Promise.resolve();
  let pr = anotando.get(r.id);
  if (pr) return pr;
  // De una versión anterior: ya trabajó ella o alguno de los suyos (los pasos de un workflow, por ejemplo).
  if (r.sesion || hijos(r).some(h => h !== t && h.sesion)) return Promise.resolve();
  const p = proy(r.proyectoId);
  pr = copiar(lugarProy(p))
    .catch(e => {
      avisarRevisores(`No pude copiar los revisores del comité de ${p.nombre} al arrancar la tarea "${r.titulo}" (${errorDe(e)}): su comité no va a usar los del proyecto.`);
      return { rev: '', archivos: [], fuera: [] };
    })
    .then(({ rev, archivos, fuera }) => {
      if (r.revBase !== undefined) return;
      r.revBase = rev || '-';
      if (archivos.length) r.revProy = archivos;
      if (fuera.length)
        avisarRevisores(
          `Estos revisores del comité de ${p.nombre} no se copiaron para la tarea "${r.titulo}" porque pasan de ${COPIA_MAX} archivos o de ${TEXTO_MAX / 1024} KB, así que su comité no los usa:\n${fuera.map(n => '- ' + n).join('\n')}`
        );
    })
    .finally(() => anotando.delete(r.id));
  anotando.set(r.id, pr);
  return pr;
}
/** Los .md que hay en el disco en la carpeta de revisores del proyecto; undefined si no se pudo leer. */
const enDisco = (dir: string) =>
  D.fs.readdir(dir).then(
    E => E.filter(a => esMd(a.name)).map(a => a.name),
    (e: Error) => (String(e?.message || e).startsWith('ENOENT') ? [] : undefined)
  );

/**
 * Los revisores del proyecto que valen para el comité de esta tarea: la copia que se hizo al arrancar. Avisa en el chat lo que no
 * cuenta (cambios posteriores, archivos que no estaban en el commit) o por qué no se pueden usar. También los deja para mostrar sus nombres.
 */
export async function revisoresDelProyecto(p: Proyecto, t: Tarea): Promise<Leido[]> {
  const L = await leerDelProyecto(p, t).catch(e => {
    avisarRevisores(`No pude leer los revisores del comité de ${p.nombre} para la tarea "${t.titulo}" (${errorDe(e)}): revisa sin los del proyecto.`);
    return [];
  });
  ponerLeidos(claveProyecto(p.id), L);
  return L;
}
async function leerDelProyecto(p: Proyecto, t: Tarea): Promise<Leido[]> {
  const lugar = lugarProy(p),
    dir = unir(p.path, ...CARPETA_REV.split('/')),
    base = t.revBase;
  if (!base || base === '-') {
    const hay = await enDisco(dir);
    if (!hay) avisarRevisores(`No pude leer la carpeta de revisores del comité ${dir} para la tarea "${t.titulo}": revisa sin los del proyecto.`);
    if (!hay?.length) return [];
    const repo = await esRepo(lugar).then(
      s => (s ? '' : 'no es un repo de git'),
      e => `git no respondió: ${errorDe(e)}`
    );
    avisarRevisores(
      `El comité de la tarea "${t.titulo}" no usa los revisores de ${dir}: ${
        !base
          ? 'arrancó con una versión anterior de HiveAgents, que no los copiaba. Las tareas nuevas sí los usan.'
          : repo
            ? `la carpeta de ${p.nombre} ${repo}, y sin un commit de antes de la tarea no hay cómo saber si la tarea los cambió.`
            : `cuando arrancó, ${p.nombre} no tenía commits (o git no respondió). Las tareas que arranquen después de commitearlos sí los usan.`
      }`
    );
    return [];
  }
  const copia = t.revProy || [];
  const L = await leerTodos(
    dir,
    'proyecto',
    copia.map(x => ({ name: x.name, leer: async () => x.texto }))
  );
  // Lo que sigue solo avisa: los revisores ya están decididos.
  const [cambios, disco] = await Promise.all([
    cambiosDesde(p, t, base).catch(e => {
      avisarRevisores(`No pude ver si cambiaron los revisores del comité de ${p.nombre} desde que arrancó la tarea "${t.titulo}" (${errorDe(e)}). Revisa con los de ese momento.`);
      return [];
    }),
    enDisco(dir)
  ]);
  const pie = `en el commit ${corto(base)}, en el que arrancó la tarea "${t.titulo}"`;
  if (cambios.length)
    avisarRevisores(
      `Hay cambios en los revisores del comité de ${p.nombre} que no estaban ${pie}, así que su comité no los usa: revisa con los de ese commit. Valen para las tareas que arranquen después de commitearlos.\n${cambios.map(x => '- ' + x).join('\n')}`
    );
  const vistos = new Set([...copia.map(x => x.name), ...cambios.map(x => x.replace(/ \([^)]*\)$/, '').split('/').pop()!)]);
  const fuera = (disco || []).filter(n => !vistos.has(n));
  if (fuera.length)
    avisarRevisores(
      `Estos revisores del comité de ${p.nombre} están en el disco pero no ${pie}, así que no cuentan: puede que .gitignore los ignore, que sean enlaces o que la carpeta se llame distinto en git (mayúsculas).\n${fuera.map(n => '- ' + unir(dir, n)).join('\n')}`
    );
  return L;
}
/** Lo que cambió en la carpeta de revisores desde base: sin commitear o en commits nuevos, en la carpeta del proyecto y en el worktree de la tarea. */
async function cambiosDesde(p: Proyecto, t: Tarea, base: string) {
  const enProy = lugarProy(p),
    enTarea = lugarDe(t);
  const L: [Lugar, string][] = [[enProy, CARPETA_REV]];
  // El worktree es el repo entero: la carpeta del proyecto puede ser una subcarpeta de él.
  if (t.worktree && enTarea.ruta !== enProy.ruta) {
    const pre = await gitFiel(enProy, ['rev-parse', '--show-prefix']);
    if (pre.code !== 0) throw new Error(pre.err || 'git rev-parse falló');
    L.push([enTarea, `:(top)${pre.out.trim()}${CARPETA_REV}`]);
  }
  const C = new Set<string>();
  for (const [lugar, spec] of L) {
    const [st, df] = await Promise.all([
      gitFiel(lugar, ['status', '--porcelain', '-z', '--untracked-files=all', '--', spec]),
      gitFiel(lugar, ['diff', '--name-only', '-z', base, 'HEAD', '--', spec])
    ]);
    if (st.code !== 0) throw new Error(st.err || 'git status falló');
    // XY ruta; un renombre trae después la ruta de antes, sola.
    const E = st.out.split('\0');
    for (let i = 0; i < E.length; i++) {
      const x = E[i]!;
      if (x.length < 4) continue;
      C.add(x.slice(3) + ' (sin commitear)');
      if (/^[RC]/.test(x)) i++;
    }
    // Si base ya no está (reescribieron la historia), no hay con qué comparar: el comité usa igual la copia.
    if (df.code !== 0) throw new Error(df.err || `git diff ${corto(base)} HEAD falló`);
    for (const x of df.out.split('\0')) if (x) C.add(x + ' (commit nuevo)');
  }
  return [...C];
}
