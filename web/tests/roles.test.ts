// Los roles: agentes de la persona, del proyecto y de los plugins instalados y activos, como los busca Claude Code en cada entorno.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { base, ponerEstado, ponerHome, procs, S } from '../src/dominio/estado.ts';
import { combinarRoles, leerAgente, leerInstalados, leerManifiesto, pluginsActivos, rolesDe, vaciarRoles } from '../src/dominio/roles.ts';
import { snapshot } from '../src/dominio/prompts.ts';
import type { Config, Estado, Proyecto, Rol, Tarea } from '../src/dominio/tipos.ts';
import { conectar, D } from '../src/puente/escritorio.ts';
import { ejecutarPlan } from '../src/servicios/acciones.ts';
import '../src/servicios/arranque.ts';
import { cargarRoles, prepararEntornos } from '../src/servicios/entornos.ts';
import { olvidarPlugins } from '../src/servicios/roles.ts';
import { orq } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { escritorioFalso } from './escritorio-falso.ts';

const WIN = { claude: 'C:\\c\\claude.exe', git: 'C:\\g\\git.exe', home: 'C:\\Users\\ana', casa: 'C:\\Users\\ana' };
const CASA = '\\\\wsl.localhost\\Ubuntu\\home\\ana',
  UBU = { claude: '/home/ana/.local/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa: CASA };
let d: ReturnType<typeof escritorioFalso>;
const asentar = (ms = 10) => new Promise<void>(r => setTimeout(r, ms));
const chat = () => (S.orqHist || []).map(m => m.texto).join('\n');
const tras = (a: string[], k: string) => (a.includes(k) ? a[a.indexOf(k) + 1] : undefined);
const md = (name: string | null, description: string | null, cuerpo = 'Hacé lo tuyo.') =>
  `---\n${name != null ? `name: ${name}\n` : ''}${description != null ? `description: ${description}\n` : ''}tools: Read, Grep\n---\n${cuerpo}\n`;
/** Un plugin instalado, con lo que hay en su carpeta. */
function plugin(F: Record<string, string>, raiz: string, id: string, ruta: string, archivos: Record<string, string>, sep = '\\', mas: object = {}) {
  const reg = `${raiz}${sep}.claude${sep}plugins${sep}installed_plugins.json`,
    J = F[reg] ? JSON.parse(F[reg]) : { version: 2, plugins: {} };
  J.plugins[id] = [{ scope: 'user', installPath: ruta, version: '1.0.0', ...mas }];
  F[reg] = JSON.stringify(J);
  const local = ruta.startsWith('/') && sep === '\\' ? CASA + ruta.replace(/^\/home\/ana/, '').replace(/\//g, '\\') : ruta;
  for (const [k, v] of Object.entries(archivos)) F[local + sep + k.split('/').join(sep)] = v;
}
const activar = (F: Record<string, string>, archivo: string, ids: Record<string, boolean>) => {
  const J = F[archivo] ? JSON.parse(F[archivo]) : {};
  F[archivo] = JSON.stringify({ ...J, enabledPlugins: { ...J.enabledPlugins, ...ids } });
};
const nombres = (L: Rol[]) => L.map(r => r.n).sort();

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  vaciarRoles();
  orq.ocupado = false;
  orq.mcp = null;
  ponerHome('C:\\Users\\ana');
});
async function con(proyectos: Partial<Proyecto>[] = [{}], hay: Parameters<typeof d.hay>[0] = { windows: WIN }, config: Partial<Config> = {}, x: Partial<Estado> = {}) {
  d.hay(hay);
  const e = base();
  ponerEstado({
    ...e,
    ...x,
    proyectos: proyectos.map((p, i) => ({ id: 'p' + i, nombre: 'demo' + i, path: 'C:\\demo' + i, ...p })),
    config: { ...e.config, comite: false, autoChad: false, panel: false, orqConfirma: false, ...config }
  });
  await prepararEntornos();
  for (const e of new Set(['windows' as const, ...S.proyectos.flatMap(p => p.entorno || [])])) await cargarRoles(e);
}
function tarea(x: Partial<Tarea> = {}) {
  const t: Tarea = { id: 'aaaaaaaa-' + S.tareas.length, nombre: 'Agent-AAA', titulo: 'arreglo', detalle: 'x', proyectoId: 'p0', rol: 'general', estado: 'encola', creada: 1, act: 1, ...x };
  S.tareas.push(t);
  return t;
}
async function arrancar(x: Partial<Tarea>) {
  tarea(x);
  planificar();
  await asentar();
  return d.procs.at(-1)!;
}
async function accion(a: object) {
  const m = { id: 'm', rol: 'orq' as const, texto: '', t: 1, acciones: [a as { tipo: string }] };
  await ejecutarPlan(m, true);
  return (m as { resultados?: string[] }).resultados![0];
}

// ——— Lo que no toca el disco ———

test('un agente se lee como lo lee Claude Code', () => {
  const b = { ent: 'windows' as const, fuente: 'usuario' as const };
  assert.deepEqual(leerAgente(md('revisor', 'Revisa "todo"'), 'r.md', b), { ok: { ...b, n: 'revisor', d: 'Revisa "todo"', archivo: 'r.md' } });
  assert.deepEqual(leerAgente('Notas sobre los agentes.', 'LEEME.md', b), { nota: true }, 'sin encabezado es una nota');
  assert.deepEqual(leerAgente('---\ncolor: red\n---\nx', 'a.md', b), { nota: true }, 'sin name ni description, también');
  assert.match((leerAgente(md(null, 'x'), 'a.md', b) as { error: string }).error, /falta name/);
  assert.match((leerAgente(md('a', null), 'a.md', b) as { error: string }).error, /falta description/);
  assert.match((leerAgente(md('a:b', 'x'), 'a.md', b) as { error: string }).error, /no puede tener ":"/);
  assert.match((leerAgente('---\nname: a\ndescription: "sin cerrar\n---\nx', 'a.md', b) as { error: string }).error, /comillas/);
  assert.match((leerAgente('---\nname: a\n', 'a.md', b) as { error: string }).error, /encabezado entre dos líneas/);
  // YAML lee estos como número, booleano o lista, y Claude Code no los carga; entre comillas son texto.
  for (const n of ['true', '123', '1.5e3', '.5', '0o17', 'null', '~', '[x]']) assert.match((leerAgente(md(n, 'x'), 'a.md', b) as { error: string }).error, /no es un texto/, n);
  for (const n of ['yes', '1_000', '0b101', '2024-01-01']) assert.equal((leerAgente(md(n, 'x'), 'a.md', b) as { ok: Rol }).ok.n, n);
  assert.equal((leerAgente(md('"123"', 'x'), 'a.md', b) as { ok: Rol }).ok.n, '123');
  // Las comillas que cuentan son las del encabezado, no las de un ejemplo en las instrucciones.
  assert.match((leerAgente(md('123', 'x', 'Ejemplo:\nname: "otro"'), 'a.md', b) as { error: string }).error, /no es un texto/);
  // Como en YAML y en Claude Code, Name no es name.
  assert.deepEqual(leerAgente('---\nName: rev\nDescription: x\n---\nx', 'a.md', b), { nota: true });
  assert.match((leerAgente('---\nName: rev\ndescription: x\n---\nx', 'a.md', b) as { error: string }).error, /falta name/);
  assert.equal((leerAgente(md(null, 'x'), 'C:\\p\\agents\\123.md', { ...b, fuente: 'plugin' }, { nombre: 'p', sub: [] }) as { ok: Rol }).ok.n, 'p:123');
  // Con bloque de varias líneas y mayúsculas, como acepta Claude Code.
  assert.equal((leerAgente('---\nname: Mi Rol\ndescription: |\n  uno\n  dos\n---\nx', 'a.md', b) as { ok: Rol }).ok.d, 'uno\ndos');
  // En un plugin: plugin:subcarpeta:name y, sin name, el nombre del archivo.
  const p = { ent: 'windows' as const, fuente: 'plugin' as const, plugin: 'rompe@mk' };
  assert.equal((leerAgente(md('seguridad', 'x'), 'C:\\p\\agents\\seguridad.md', p, { nombre: 'rompe', sub: [] }) as { ok: Rol }).ok.n, 'rompe:seguridad');
  assert.equal((leerAgente(md('hondo', 'x'), 'C:\\p\\agents\\web\\h.md', p, { nombre: 'rompe', sub: ['web'] }) as { ok: Rol }).ok.n, 'rompe:web:hondo');
  assert.equal((leerAgente(md(null, 'x'), 'C:\\p\\agents\\carga.md', p, { nombre: 'rompe', sub: [] }) as { ok: Rol }).ok.n, 'rompe:carga');
});
test('los plugins activos: cada configuración pisa a la anterior, plugin por plugin', () => {
  const usuario = { enabledPlugins: { 'a@m': true, 'b@m': true, 'c@m': true } },
    proyecto = { enabledPlugins: { 'b@m': false, 'd@m': true } },
    local = { enabledPlugins: { 'd@m': false, 'e@m': true } },
    administrada = { enabledPlugins: { 'a@m': false } };
  assert.deepEqual(pluginsActivos([usuario, proyecto, local, administrada]).sort(), ['c@m', 'e@m']);
  assert.deepEqual(pluginsActivos([undefined, null, { enabledPlugins: ['a@m'] }, { enabledPlugins: { 'x@m': 'sí' } }]), [], 'lo que no es true no activa');
});
test('el registro de plugins y el manifiesto', () => {
  const reg = JSON.stringify({
    version: 2,
    plugins: {
      'a@m': [
        { scope: 'project', projectPath: 'C:\\otro', installPath: 'C:\\c\\a\\viejo' },
        { scope: 'user', installPath: 'C:\\c\\a\\1' },
        { scope: 'local', projectPath: 'C:\\demo', installPath: 'C:\\c\\a\\2' }
      ],
      'b@m': { installPath: '/c/b' },
      'c@m': [{ scope: 'user' }]
    }
  });
  const enDemo = leerInstalados(reg, pp => pp === 'C:\\demo') as Map<string, string>;
  assert.deepEqual([...enDemo], [['a@m', 'C:\\c\\a\\2'], ['b@m', '/c/b'], ['c@m', '']]);
  assert.equal((leerInstalados(reg, () => false) as Map<string, string>).get('a@m'), 'C:\\c\\a\\1');
  assert.equal(leerInstalados('{', () => false), 'no es un JSON válido');
  assert.equal(leerInstalados('{"version":2}', () => false), 'no tiene la lista de plugins');
  assert.deepEqual(leerManifiesto(undefined, 'rompe@mk'), { nombre: 'rompe' });
  assert.deepEqual(leerManifiesto('{"name":"otro","agents":"./x/a.md"}', 'rompe@mk'), { nombre: 'otro', agentes: ['./x/a.md'] });
  assert.match((leerManifiesto('{"agents":3}', 'rompe@mk') as { error: string }).error, /agents tiene que ser/);
  assert.match((leerManifiesto('{nombre', 'rompe@mk') as { error: string }).error, /no es un JSON válido/);
});
test('dos roles con el mismo nombre: primero el del proyecto, después el de la persona y después el del plugin', () => {
  const r = (fuente: Rol['fuente'], archivo: string): Rol => ({ ent: 'windows', n: 'x', d: '', fuente, archivo });
  const { roles, choques } = combinarRoles([r('plugin', 'p'), r('usuario', 'u'), r('proyecto', 'a'), r('proyecto', 'b')]);
  assert.deepEqual(
    roles.map(x => x.archivo),
    ['a']
  );
  assert.deepEqual(
    choques.map(c => c.gana.archivo + '>' + c.pierde.archivo),
    ['a>b', 'a>u', 'a>p']
  );
});

// ——— Leídos del disco ———

test('los agentes del proyecto valen solo en ese proyecto, y también los de sus subcarpetas', async () => {
  d.F['~\\.claude\\agents\\mio.md'] = md('mio', 'De la persona.');
  d.F['~\\.claude\\agents\\equipo\\otro.md'] = md('otro', 'En una subcarpeta.');
  d.F['C:\\demo0\\.claude\\agents\\api.md'] = md('api', 'Conoce la API de demo0.');
  d.F['C:\\demo0\\.claude\\agents\\web\\front.md'] = md('front', 'El front.');
  d.F['C:\\demo0\\.claude\\agents\\LEEME.md'] = 'Así armamos los agentes.';
  d.F['C:\\demo0\\.git'] = '';
  await con([{}, {}]);
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['api', 'front', 'mio', 'otro']);
  assert.deepEqual(nombres(rolesDe('windows', 'p1')), ['mio', 'otro']);
  assert.equal(rolesDe('windows', 'p0').find(r => r.n === 'api')!.fuente, 'proyecto');
  assert.equal(chat(), '', 'una nota sin encabezado no se avisa');
  // Se puede crear una tarea con él solo en su proyecto.
  assert.equal(await accion({ tipo: 'crear_tarea', proyecto: 'p0', titulo: 'a', detalle: 'x', rol: 'api' }), 'ok');
  assert.equal(await accion({ tipo: 'crear_tarea', proyecto: 'p1', titulo: 'b', detalle: 'x', rol: 'api' }), 'ok');
  assert.deepEqual(
    S.tareas.map(t => t.rol),
    ['api', 'general']
  );
});
test('Claude Code sube desde la carpeta del proyecto hasta la raíz del repo, y el más cercano gana', async () => {
  d.F['C:\\repo\\.git'] = '';
  d.F['C:\\repo\\.claude\\agents\\a.md'] = md('raiz', 'Del repo.');
  d.F['C:\\repo\\.claude\\agents\\b.md'] = md('pisado', 'El de arriba.');
  d.F['C:\\repo\\app\\.claude\\agents\\b.md'] = md('pisado', 'El de cerca.');
  d.F['C:\\.claude\\agents\\c.md'] = md('fuera', 'Fuera del repo.');
  await con([{ path: 'C:\\repo\\app' }]);
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['pisado', 'raiz']);
  assert.equal(rolesDe('windows', 'p0').find(r => r.n === 'pisado')!.d, 'El de cerca.');
  assert.match(chat(), /dos roles pisado en Windows: uso el del proyecto \(C:\\repo\\app\\\.claude\\agents\\b\.md\), el más cercano a la carpeta de trabajo, y no el del proyecto \(C:\\repo\\\.claude\\agents\\b\.md\)/);
  // Sin repo sigue subiendo, pero no entra en la carpeta personal: esos son de la persona.
  vaciarRoles();
  d.F['C:\\Users\\ana\\.claude\\agents\\x.md'] = md('casa', 'x');
  await con([{ path: 'C:\\Users\\ana\\cosas\\demo' }]);
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), []);
});
test('los plugins instalados y activos, con el nombre del plugin adelante', async () => {
  const R = 'C:\\Users\\ana\\.claude\\plugins\\cache\\mk\\rompedor\\0.1.0';
  plugin(d.F, '~', 'rompedor@mk', R, {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'rompedor', version: '0.1.0' }),
    'agents/seguridad.md': md('seguridad', 'Busca agujeros de seguridad.'),
    'agents/web/humo.md': md('humo', 'Prueba de humo.'),
    'agents/carga.md': md(null, 'Carga moderada.')
  });
  // El manifiesto puede elegir sus agentes: entonces no se mira agents/.
  plugin(d.F, '~', 'elige@mk', 'C:\\p\\elige', {
    '.claude-plugin/plugin.json': JSON.stringify({ name: 'elige', agents: ['./otros/uno.md'] }),
    'otros/uno.md': md('uno', 'El elegido.'),
    'agents/ignorado.md': md('ignorado', 'x')
  });
  // Instalado pero apagado, e instalado sin activar.
  plugin(d.F, '~', 'apagado@mk', 'C:\\p\\apagado', { 'agents/a.md': md('a', 'x') });
  plugin(d.F, '~', 'quieto@mk', 'C:\\p\\quieto', { 'agents/a.md': md('a', 'x') });
  activar(d.F, '~\\.claude\\settings.json', { 'rompedor@mk': true, 'elige@mk': true, 'apagado@mk': false });
  await con();
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['elige:uno', 'rompedor:carga', 'rompedor:seguridad', 'rompedor:web:humo']);
  const r = rolesDe('windows', 'p0').find(r => r.n === 'rompedor:seguridad')!;
  assert.deepEqual([r.fuente, r.plugin, r.d], ['plugin', 'rompedor@mk', 'Busca agujeros de seguridad.']);
  assert.equal(chat(), '');
});
test('la configuración del proyecto y la administrada también activan o apagan plugins', async () => {
  plugin(d.F, '~', 'a@mk', 'C:\\p\\a', { 'agents/x.md': md('x', 'A') });
  plugin(d.F, '~', 'b@mk', 'C:\\p\\b', { 'agents/x.md': md('x', 'B') });
  plugin(d.F, '~', 'c@mk', 'C:\\p\\c', { 'agents/x.md': md('x', 'C') });
  activar(d.F, '~\\.claude\\settings.json', { 'a@mk': true, 'b@mk': true });
  activar(d.F, 'C:\\demo0\\.claude\\settings.json', { 'b@mk': false, 'c@mk': true });
  activar(d.F, 'C:\\demo1\\.claude\\settings.local.json', { 'c@mk': true });
  activar(d.F, 'C:\\Program Files\\ClaudeCode\\managed-settings.json', { 'a@mk': false });
  await con([{}, {}, {}]);
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['c:x']);
  assert.deepEqual(nombres(rolesDe('windows', 'p1')), ['b:x', 'c:x']);
  assert.deepEqual(nombres(rolesDe('windows', 'p2')), ['b:x']);
  // Sin proyecto, los que activa la persona.
  assert.deepEqual(nombres(rolesDe('windows').filter(r => r.fuente === 'plugin')), ['b:x']);
});
test('un .md roto o un plugin mal instalado no rompen la lista: se ignoran y se avisa una vez', async () => {
  d.F['~\\.claude\\agents\\bien.md'] = md('bien', 'Anda.');
  d.F['~\\.claude\\agents\\sin-desc.md'] = md('sindesc', null);
  d.F['~\\.claude\\agents\\comillas.md'] = '---\nname: roto\ndescription: "sin cerrar\n---\nx';
  d.F['C:\\demo0\\.claude\\agents\\dos-puntos.md'] = md('a:b', 'x');
  plugin(d.F, '~', 'bueno@mk', 'C:\\p\\bueno', { 'agents/x.md': md('x', 'Bueno.') });
  plugin(d.F, '~', 'manif@mk', 'C:\\p\\manif', { '.claude-plugin/plugin.json': '{"name": ', 'agents/x.md': md('x', 'x') });
  plugin(d.F, '~', 'ruta@mk', 'C:\\p\\ruta', { '.claude-plugin/plugin.json': JSON.stringify({ agents: ['../fuera.md', './bien.md'] }), 'bien.md': md('bien', 'x') });
  plugin(d.F, '~', 'borrado@mk', 'C:\\p\\borrado', {});
  activar(d.F, '~\\.claude\\settings.json', { 'bueno@mk': true, 'manif@mk': true, 'ruta@mk': true, 'borrado@mk': true, 'fantasma@mk': true });
  await con();
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['bien', 'bueno:x', 'ruta:bien']);
  const c = chat();
  assert.match(c, /El agente de ~\\\.claude\\agents\\sin-desc\.md no aparece como rol: falta description/);
  assert.match(c, /El agente de ~\\\.claude\\agents\\comillas\.md no aparece como rol: el valor de description abre comillas/);
  assert.match(c, /El agente de C:\\demo0\\\.claude\\agents\\dos-puntos\.md no aparece como rol: el name "a:b" no puede tener ":"/);
  assert.match(c, /El plugin manif@mk de Windows está activo pero \.claude-plugin\/plugin\.json no es un JSON válido/);
  assert.match(c, /El plugin ruta@mk de Windows nombra un agente que no se puede usar \(\.\.\/fuera\.md\)/);
  assert.match(c, /El plugin borrado@mk de Windows está activo pero no está su carpeta \(C:\\p\\borrado\)/);
  assert.match(c, /El plugin fantasma@mk de Windows está activo pero no está instalado/);
  // Leer de nuevo no repite los avisos.
  const antes = S.orqHist!.length;
  await cargarRoles('windows');
  assert.equal(S.orqHist!.length, antes);
  // Un registro o una configuración rotos tampoco.
  vaciarRoles();
  d.F['~\\.claude\\plugins\\installed_plugins.json'] = '{ roto';
  d.F['~\\.claude\\settings.json'] = '{ roto';
  await con();
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['bien']);
  assert.match(chat(), /No pude leer los plugins instalados de Windows: ~\\\.claude\\plugins\\installed_plugins\.json no es un JSON válido/);
});
test('con el mismo nombre gana el del proyecto, después el de la persona y después el del plugin, y se avisa', async () => {
  d.F['~\\.claude\\agents\\rev.md'] = md('revisor', 'De la persona.');
  d.F['C:\\demo0\\.claude\\agents\\rev.md'] = md('revisor', 'Del proyecto.');
  d.F['~\\.claude\\agents\\a.md'] = md('doble', 'Primero.');
  d.F['~\\.claude\\agents\\b.md'] = md('doble', 'Segundo.');
  // Dos plugins con el mismo nombre en dos marketplaces dan los mismos roles.
  plugin(d.F, '~', 'rompe@uno', 'C:\\p\\uno', { 'agents/x.md': md('x', 'Uno.') });
  plugin(d.F, '~', 'rompe@dos', 'C:\\p\\dos', { 'agents/x.md': md('x', 'Dos.') });
  activar(d.F, '~\\.claude\\settings.json', { 'rompe@uno': true, 'rompe@dos': true });
  await con([{}, {}]);
  const R0 = rolesDe('windows', 'p0'),
    R1 = rolesDe('windows', 'p1');
  assert.equal(R0.find(r => r.n === 'revisor')!.d, 'Del proyecto.');
  assert.equal(R1.find(r => r.n === 'revisor')!.d, 'De la persona.');
  assert.equal(R0.find(r => r.n === 'doble')!.d, 'Primero.');
  assert.equal(R0.find(r => r.n === 'rompe:x')!.d, 'Uno.');
  const c = chat();
  assert.match(c, /Hay dos roles revisor en Windows: uso el del proyecto \(C:\\demo0\\\.claude\\agents\\rev\.md\) y no el de tu carpeta personal \(~\\\.claude\\agents\\rev\.md\), como hace Claude Code/);
  assert.match(c, /Hay dos roles doble en Windows: uso el de tu carpeta personal \(~\\\.claude\\agents\\a\.md\) y no el de tu carpeta personal \(~\\\.claude\\agents\\b\.md\)\./);
  assert.match(c, /Hay dos roles rompe:x en Windows: uso el del plugin rompe@uno/);
  // La tarea de ese proyecto arranca con el del proyecto: Claude Code elige igual.
  const p = await arrancar({ rol: 'revisor' });
  assert.equal(tras(p.args, '--agent'), 'revisor');
});
test('una tarea arranca con el agente de un plugin o del proyecto, y Claude Code lo recibe por --agent', async () => {
  plugin(d.F, '~', 'rompedor@mk', 'C:\\p\\rompedor', { 'agents/seguridad.md': md('seguridad', 'Seguridad.') });
  activar(d.F, '~\\.claude\\settings.json', { 'rompedor@mk': true });
  d.F['C:\\demo0\\.claude\\agents\\api.md'] = md('api', 'La API.');
  await con();
  assert.equal(tras((await arrancar({ rol: 'rompedor:seguridad' })).args, '--agent'), 'rompedor:seguridad');
  assert.equal(tras((await arrancar({ rol: 'api' })).args, '--agent'), 'api');
  assert.equal(tras((await arrancar({ rol: 'tester' })).args, '--agent'), undefined, 'un rol libre trabaja como general');
  assert.match(tras(d.procs.at(-1)!.args, '--append-system-prompt')!, /se usa ese agente: api, rompedor:seguridad\./);
  assert.equal(chat(), '');
});
test('si el agente ya no está donde trabaja la tarea, arranca como general y se avisa: claude no arrancaría', async () => {
  plugin(d.F, '~', 'rompedor@mk', 'C:\\p\\rompedor', { 'agents/seguridad.md': md('seguridad', 'Seguridad.') });
  activar(d.F, '~\\.claude\\settings.json', { 'rompedor@mk': true });
  d.F['C:\\demo0\\.claude\\agents\\api.md'] = md('api', 'La API.');
  await con();
  // El worktree es otra rama: no tiene el agente del proyecto, sin commitear.
  d.F['C:\\demo0.wt\\1\\.git'] = '';
  let p = await arrancar({ rol: 'api', worktree: 'C:\\demo0.wt\\1', sesion: 's', estado: 'encola', titulo: 'en worktree' });
  assert.equal(tras(p.args, '--agent'), undefined);
  assert.match(chat(), /El rol api no está en C:\\demo0\.wt\\1 \(Windows\), donde trabaja la tarea "en worktree": Claude Code no lo encontraría, así que trabaja como general\./);
  // Sacaron el plugin desde que arrancó la app.
  activar(d.F, '~\\.claude\\settings.json', { 'rompedor@mk': false });
  p = await arrancar({ rol: 'rompedor:seguridad', titulo: 'sin plugin' });
  assert.equal(tras(p.args, '--agent'), undefined);
  assert.match(chat(), /El rol rompedor:seguridad no está en C:\\demo0 \(Windows\), donde trabaja la tarea "sin plugin"/);
});
test('un agente que se sumó con la app abierta se puede usar sin reiniciarla', async () => {
  await con();
  d.F['C:\\demo0\\.claude\\agents\\nuevo.md'] = md('nuevo', 'Recién hecho.');
  assert.equal(await accion({ tipo: 'crear_tarea', proyecto: 'p0', titulo: 'a', detalle: 'x', rol: 'nuevo' }), 'ok');
  assert.equal(S.tareas[0]!.rol, 'nuevo');
  assert.equal(
    await accion({ tipo: 'crear_workflow', proyecto: 'p0', titulo: 'w', objetivo: 'o', pasos: [{ id: 'a', titulo: 'A', detalle: 'x', rol: 'nuevo' }] }),
    'ok'
  );
});
test('el Orquestador recibe los roles nuevos con su descripción, de dónde salen y dónde valen', async () => {
  d.F['~\\.claude\\agents\\mio.md'] = md('mio', 'De la persona.');
  d.F['C:\\demo0\\.claude\\agents\\api.md'] = md('api', '|\n  Conoce\n  la API.');
  plugin(d.F, '~', 'rompedor@mk', 'C:\\p\\rompedor', { 'agents/seguridad.md': md('seguridad', 'Busca agujeros.') });
  plugin(d.F, '~', 'solo@mk', 'C:\\p\\solo', { 'agents/x.md': md('x', 'Solo en demo1.') });
  activar(d.F, '~\\.claude\\settings.json', { 'rompedor@mk': true });
  activar(d.F, 'C:\\demo1\\.claude\\settings.json', { 'solo@mk': true, 'rompedor@mk': false });
  d.F[`${CASA}\\.claude\\agents\\linux.md`] = md('linux', 'En Ubuntu.');
  await con([{}, {}, { path: CASA + '\\demo', entorno: 'wsl:Ubuntu' }], { windows: WIN, Ubuntu: UBU });
  assert.deepEqual(JSON.parse(snapshot()).roles, [
    'general: Claude Code estándar',
    'mio (agente de la persona): De la persona.',
    'rompedor:seguridad (plugin rompedor@mk; no en el proyecto demo1): Busca agujeros.',
    'api (agente del proyecto; solo en el proyecto demo0): Conoce la API.',
    'solo:x (plugin solo@mk; solo en el proyecto demo1): Solo en demo1.',
    'linux (agente de la persona; solo en Ubuntu (WSL)): En Ubuntu.'
  ]);
});
test('en WSL se lee el disco de la distro y las rutas que escribió su Claude Code', async () => {
  d.F[`${CASA}\\.claude\\agents\\a.md`] = md('mio', 'De Ubuntu.');
  d.F['~\\.claude\\agents\\w.md'] = md('dewindows', 'De Windows.');
  plugin(d.F, CASA, 'rompedor@mk', '/home/ana/.claude/plugins/cache/mk/rompedor/0.1.0', { 'agents/seguridad.md': md('seguridad', 'x') });
  activar(d.F, `${CASA}\\.claude\\settings.json`, { 'rompedor@mk': true });
  d.F['\\\\wsl.localhost\\Ubuntu\\etc\\claude-code\\managed-settings.json'] = JSON.stringify({ enabledPlugins: {} });
  d.F[`${CASA}\\demo\\.claude\\agents\\p.md`] = md('delproyecto', 'x');
  await con([{ path: CASA + '\\demo', entorno: 'wsl:Ubuntu' }], { windows: WIN, Ubuntu: UBU });
  assert.deepEqual(nombres(rolesDe('wsl:Ubuntu', 'p0')), ['delproyecto', 'mio', 'rompedor:seguridad']);
  assert.deepEqual(nombres(rolesDe('windows')), ['dewindows']);
  assert.equal(rolesDe('wsl:Ubuntu', 'p0').find(r => r.fuente === 'plugin')!.archivo, `${CASA}\\.claude\\plugins\\cache\\mk\\rompedor\\0.1.0\\agents\\seguridad.md`);
  const p = await arrancar({ rol: 'rompedor:seguridad' });
  assert.deepEqual([p.o, tras(p.args, '--agent')], [{ cwd: '/home/ana/demo', distro: 'Ubuntu' }, 'rompedor:seguridad']);
  // La administrada de la distro manda.
  vaciarRoles();
  d.F['\\\\wsl.localhost\\Ubuntu\\etc\\claude-code\\managed-settings.json'] = JSON.stringify({ enabledPlugins: { 'rompedor@mk': false } });
  await con([{ path: CASA + '\\demo', entorno: 'wsl:Ubuntu' }], { windows: WIN, Ubuntu: UBU });
  assert.deepEqual(nombres(rolesDe('wsl:Ubuntu', 'p0')), ['delproyecto', 'mio']);
});
test('en Linux, con sus rutas y su configuración administrada', async () => {
  d = escritorioFalso({}, 'linux');
  await conectar();
  ponerHome('/home/ana');
  d.F['~/.claude/agents/mio.md'] = md('mio', 'x');
  d.F['/srv/demo/.claude/agents/api.md'] = md('api', 'x');
  d.F['/srv/demo/.git'] = '';
  plugin(d.F, '~', 'rompedor@mk', '/home/ana/.claude/plugins/cache/mk/rompedor/0.1.0', { 'agents/seguridad.md': md('seguridad', 'x'), 'agents/sub/b.md': md('b', 'x') }, '/');
  plugin(d.F, '~', 'otro@mk', '/opt/otro', { 'agents/x.md': md('x', 'x') }, '/');
  activar(d.F, '~/.claude/settings.json', { 'rompedor@mk': true, 'otro@mk': true });
  activar(d.F, '/etc/claude-code/managed-settings.json', { 'otro@mk': false });
  await con([{ path: '/srv/demo' }], { windows: { ...WIN, claude: '/home/ana/.local/bin/claude', home: '/home/ana', casa: '/home/ana' } });
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), ['api', 'mio', 'rompedor:seguridad', 'rompedor:sub:b']);
  const p = await arrancar({ rol: 'rompedor:sub:b' });
  assert.equal(tras(p.args, '--agent'), 'rompedor:sub:b');
});
test('lo de la persona también se vuelve a leer: un agente borrado no se pasa a claude y uno nuevo se puede usar', async () => {
  d.F['~\\.claude\\agents\\mio.md'] = md('mio', 'Mío.');
  await con();
  delete d.F['~\\.claude\\agents\\mio.md'];
  const p = await arrancar({ rol: 'mio', titulo: 'sin el mío' });
  assert.equal(tras(p.args, '--agent'), undefined);
  assert.match(chat(), /El rol mio no está en C:\\demo0 \(Windows\), donde trabaja la tarea "sin el mío"/);
  assert.deepEqual(nombres(rolesDe('windows', 'p0')), [], 'sin la carpeta no queda ninguno');
  d.F['~\\.claude\\agents\\nuevo.md'] = md('nuevo', 'Recién hecho.');
  assert.equal(await accion({ tipo: 'crear_tarea', proyecto: 'p0', titulo: 'a', detalle: 'x', rol: 'nuevo' }), 'ok');
  assert.equal(S.tareas.at(-1)!.rol, 'nuevo');
});
test('los nombres repetidos de la persona o de dos plugins se avisan aunque no haya proyectos', async () => {
  d.F['~\\.claude\\agents\\a.md'] = md('doble', 'Primero.');
  d.F['~\\.claude\\agents\\b.md'] = md('doble', 'Segundo.');
  await con([]);
  assert.match(chat(), /Hay dos roles doble en Windows: uso el de tu carpeta personal \(~\\\.claude\\agents\\a\.md\) y no el de tu carpeta personal \(~\\\.claude\\agents\\b\.md\)\./);
});
test('un plugin sin agentes no da roles ni avisos', async () => {
  plugin(d.F, '~', 'skills@mk', 'C:\\p\\skills', { '.claude-plugin/plugin.json': JSON.stringify({ name: 'skills' }), 'skills/x/SKILL.md': 'x' });
  activar(d.F, '~\\.claude\\settings.json', { 'skills@mk': true });
  await con();
  assert.deepEqual([nombres(rolesDe('windows', 'p0')), chat()], [[], '']);
});
test('una carpeta enlazada dentro de agents también cuenta, como en Claude Code; un enlace que no es carpeta, no', async () => {
  d.F['~\\.claude\\agents\\enlazada\\a.md'] = md('enlazado', 'x');
  d.F['~\\.claude\\agents\\suelto'] = 'no es una carpeta';
  const leer = D.fs.readdir.bind(D.fs);
  Object.assign(D.fs, {
    readdir: async (p: string) => {
      if (p.endsWith('suelto')) throw new Error('ENOTDIR: ' + p);
      return (await leer(p)).map(e => (['enlazada', 'suelto'].includes(e.name) ? { ...e, isFile: false, isDirectory: false, isSymbolicLink: true } : e));
    }
  });
  await con();
  assert.deepEqual([nombres(rolesDe('windows', 'p0')), chat()], [['enlazado'], '']);
});

/** Anota cada lectura del disco desde ahora. */
function lecturas() {
  const L: string[] = [];
  const rf = D.fs.readFile.bind(D.fs),
    rd = D.fs.readdir.bind(D.fs);
  Object.assign(D.fs, {
    readFile: ((p: string, ...x: unknown[]) => (L.push('archivo ' + p), (rf as (...a: unknown[]) => unknown)(p, ...x))) as typeof D.fs.readFile,
    readdir: ((p: string) => (L.push('carpeta ' + p), rd(p))) as typeof D.fs.readdir
  });
  return L;
}
test('antes de cada turno se busca solo el rol pedido: no se recorren todos los plugins ni todos los agentes', async () => {
  for (let i = 0; i < 20; i++) plugin(d.F, '~', `p${i}@mk`, `C:\\p\\p${i}`, { 'agents/a.md': md('a', 'x'), 'agents/b.md': md('b', 'x') });
  activar(d.F, '~\\.claude\\settings.json', Object.fromEntries(Array.from({ length: 20 }, (_, i) => [`p${i}@mk`, true])));
  for (let i = 0; i < 30; i++) d.F[`~\\.claude\\agents\\a${i}.md`] = md(i === 7 ? 'siete' : 'a' + i, 'x');
  await con();
  olvidarPlugins();
  let L = lecturas();
  assert.equal(tras((await arrancar({ rol: 'p13:b' })).args, '--agent'), 'p13:b');
  assert.deepEqual(
    L.filter(x => x.includes('C:\\p\\')).filter(x => !x.includes('C:\\p\\p13\\')),
    [],
    'de los plugins, solo el del rol'
  );
  // Uno de la persona: el archivo del que salió, y nada más de su carpeta.
  L = lecturas();
  assert.equal(tras((await arrancar({ rol: 'siete' })).args, '--agent'), 'siete');
  assert.deepEqual(
    L.filter(x => x.includes('~\\.claude\\agents')),
    ['archivo ~\\.claude\\agents\\a7.md']
  );
  assert.equal(L.filter(x => x.includes('C:\\p\\')).length, 0, 'ni un plugin');
});
test('al leer todo, cada plugin se lee una vez aunque lo usen varios proyectos, y el registro también', async () => {
  for (let i = 0; i < 5; i++) plugin(d.F, '~', `p${i}@mk`, `C:\\p\\p${i}`, { 'agents/a.md': md('a', 'x') });
  activar(d.F, '~\\.claude\\settings.json', Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`p${i}@mk`, true])));
  await con([{}, {}, {}, {}]);
  olvidarPlugins();
  const L = lecturas();
  await cargarRoles('windows');
  const veces = (x: string) => L.filter(l => l === x).length;
  assert.equal(veces('archivo C:\\p\\p3\\agents\\a.md'), 1);
  assert.equal(veces('archivo ~\\.claude\\plugins\\installed_plugins.json'), 1);
  assert.equal(veces('archivo ~\\.claude\\settings.json'), 1);
  for (let i = 0; i < 4; i++) assert.deepEqual(nombres(rolesDe('windows', 'p' + i)), ['p0:a', 'p1:a', 'p2:a', 'p3:a', 'p4:a']);
});
test('un ciclo de enlaces dentro de agents termina pronto', async () => {
  d.F['~\\.claude\\agents\\a.md'] = md('a', 'x');
  const rd = D.fs.readdir.bind(D.fs);
  let n = 0;
  Object.assign(D.fs, {
    readdir: async (p: string) => {
      n++;
      // Cada carpeta tiene tres enlaces a sí misma: sin tope serían 3⁵ carpetas.
      if (!p.startsWith('~\\.claude\\agents')) return rd(p);
      const enlace = (name: string) => ({ name, isFile: false, isDirectory: false, isSymbolicLink: true });
      return [{ name: 'a.md', isFile: true, isDirectory: false, isSymbolicLink: false }, enlace('b1'), enlace('b2'), enlace('b3')];
    }
  });
  await con();
  assert.ok(n < 100, `${n} lecturas de carpetas`);
  assert.ok(rolesDe('windows', 'p0').some(r => r.n === 'a'));
});
test('un rol que no es un agente ("revisor" de un equipo) no hace leer los .md en cada turno, hasta que cambia la carpeta', async () => {
  for (let i = 0; i < 10; i++) d.F[`~\\.claude\\agents\\a${i}.md`] = md('a' + i, 'x');
  d.F['~\\.claude\\agents\\equipo\\b.md'] = md('b', 'x');
  d.F['C:\\demo0\\.claude\\agents\\api.md'] = md('api', 'x');
  d.F['C:\\demo0\\.git'] = '';
  // Las carpetas tienen fecha de modificación, como en el disco de verdad.
  const fecha: Record<string, number> = {},
    st = D.fs.stat.bind(D.fs);
  Object.assign(D.fs, { stat: async (p: string) => (/agents(\\equipo)?$/.test(p) ? { isDirectory: true, mtimeMs: fecha[p] ?? 1 } : st(p)) });
  await con();
  const L = lecturas();
  for (let i = 0; i < 2; i++) assert.equal(tras((await arrancar({ rol: 'revisor', titulo: 'turno ' + i })).args, '--agent'), undefined);
  assert.deepEqual(
    L.filter(x => /\.md$/.test(x) || x.startsWith('carpeta ')),
    [],
    'ni en el primer turno: lo leído al arrancar la app quedó en memoria'
  );
  // La persona crea el agente: cambia la fecha de su carpeta y el próximo turno lo usa.
  d.F['~\\.claude\\agents\\equipo\\revisor.md'] = md('revisor', 'Revisa.');
  fecha['~\\.claude\\agents\\equipo'] = 2;
  assert.equal(tras((await arrancar({ rol: 'revisor', titulo: 'turno 2' })).args, '--agent'), 'revisor');
  assert.ok(L.includes('archivo ~\\.claude\\agents\\equipo\\revisor.md'));
  // Y uno que sí es agente: solo se confirma su archivo.
  L.length = 0;
  assert.equal(tras((await arrancar({ rol: 'api', titulo: 'turno 3' })).args, '--agent'), 'api');
  assert.deepEqual(
    L.filter(x => /\.md$/.test(x)),
    ['archivo C:\\demo0\\.claude\\agents\\api.md']
  );
});
test('un rol inventado con ":" no hace leer ningún plugin', async () => {
  for (let i = 0; i < 5; i++) plugin(d.F, '~', `p${i}@mk`, `C:\\p\\p${i}`, { 'agents/a.md': md('a', 'x') });
  activar(d.F, '~\\.claude\\settings.json', Object.fromEntries(Array.from({ length: 5 }, (_, i) => [`p${i}@mk`, true])));
  await con();
  olvidarPlugins();
  const L = lecturas();
  assert.equal(tras((await arrancar({ rol: 'qa:seguridad' })).args, '--agent'), undefined);
  assert.deepEqual(
    L.filter(x => x.includes('C:\\p\\')),
    []
  );
});
