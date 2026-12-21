// Proyectos que trabajan en WSL: detección, lanzamiento, rutas y migración de lo guardado por versiones anteriores.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { detectados, distros, entDe, notaEntorno } from '../src/dominio/entornos.ts';
import { base, ponerEstado, ponerHome, procs, roles, S } from '../src/dominio/estado.ts';
import type { Config, Estado, Proyecto, Tarea } from '../src/dominio/tipos.ts';
import { conectar, D } from '../src/puente/escritorio.ts';
import { git } from '../src/puente/git.ts';
import { ejecutarPlan } from '../src/servicios/acciones.ts';
import { cargarTodo } from '../src/servicios/arranque.ts';
import { abrirArchivos } from '../src/servicios/archivos.ts';
import { leerArtifacts } from '../src/servicios/artifacts.ts';
import { crearEfimera } from '../src/servicios/efimeras.ts';
import { cargarRoles, entornoPara, prepararEntornos } from '../src/servicios/entornos.ts';
import { orq, pedirAlOrquestador } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { abrirTerminal } from '../src/servicios/terminal.ts';
import { escritorioFalso } from './escritorio-falso.ts';

const CASA = '\\\\wsl.localhost\\Ubuntu\\home\\ana';
const WIN = { claude: 'C:\\c\\claude.exe', git: 'C:\\g\\git.exe' },
  UBU = { claude: '/home/ana/.local/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa: CASA };
let d: ReturnType<typeof escritorioFalso>;
const asentar = (ms = 10) => new Promise<void>(r => setTimeout(r, ms));
const chat = () => (S.orqHist || []).map(m => m.texto).join('\n');

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  roles.length = 0;
  orq.ocupado = false;
  orq.mcp = null;
  ponerHome('C:\\Users\\ana');
});
/** Arranca con esos proyectos, con lo que haya en cada entorno. */
async function con(hay: Parameters<typeof d.hay>[0], proyectos: Partial<Proyecto>[] = [], config: Partial<Config> = {}, x: Partial<Estado> = {}) {
  d.hay(hay);
  const e = base();
  ponerEstado({
    ...e,
    ...x,
    proyectos: proyectos.map((p, i) => ({ id: 'p' + i, nombre: 'demo' + i, path: 'C:\\demo', ...p })),
    config: { ...e.config, comite: false, autoChad: false, panel: false, orqConfirma: false, ...config }
  });
  await prepararEntornos();
}
function tarea(x: Partial<Tarea> = {}) {
  const t: Tarea = { id: 'aaaaaaaa-' + S.tareas.length, nombre: 'Agent-AAA', titulo: 'arreglo', detalle: 'x', proyectoId: 'p0', rol: 'general', estado: 'encola', creada: 1, act: 1, ...x };
  S.tareas.push(t);
  return t;
}
async function accion(a: object) {
  const m = { id: 'm', rol: 'orq' as const, texto: '', t: 1, acciones: [a as { tipo: string }] };
  await ejecutarPlan(m, true);
  return (m as { resultados?: string[] }).resultados![0];
}
const tras = (a: string[], k: string) => a[a.indexOf(k) + 1];

test('con claude en Windows no se arranca ninguna distro y nada cambia', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [{}]);
  assert.ok(d.miradas.every(x => x === ''));
  assert.deepEqual([S.config.entorno, S.proyectos[0]!.entorno, chat()], [undefined, 'windows', '']);
  const t = tarea();
  planificar();
  await asentar();
  const p = d.procs[0]!;
  assert.deepEqual([p.exe, p.o], ['C:\\c\\claude.exe', { cwd: 'C:\\demo' }]);
  assert.equal(tras(p.args, '--mcp-config'), 'C:\\Users\\ana\\.gestos\\mcp-p0.json');
  assert.doesNotMatch(tras(p.args, '--append-system-prompt')!, /WSL/);
  assert.equal(t.entorno, 'windows');
});
test('con claude solo en WSL, el Orquestador y los proyectos de Windows usan la distro, y se avisa', async () => {
  await con({ windows: {}, Debian: {}, Ubuntu: UBU }, [{}]);
  assert.deepEqual([S.config.entorno, S.proyectos[0]!.entorno], ['wsl:Ubuntu', 'wsl:Ubuntu']);
  assert.match(chat(), /Orquestador usa el de \*\*Ubuntu \(WSL\)\*\*/);
  pedirAlOrquestador('hola');
  const p = d.procs[0]!;
  assert.deepEqual([p.exe, p.o], ['claude', { cwd: '~', distro: 'Ubuntu' }]);
  assert.match(tras(p.args, '--append-system-prompt')!, /WSL \(distro Ubuntu, Linux\)[\s\S]*\/mnt\/c\/Users\/ana/);
  assert.ok(p.args.includes('Bash(gh.exe *)') && p.args.includes('Bash(gh *)'));
  assert.match(p.entrada, /"carpeta": "\/mnt\/c\/demo"[\s\S]*"carpeta_personal": "\/home\/ana"/);
});
test('una tarea de WSL: carpeta, MCP, adjuntos, agentes y nota con rutas de Linux', async () => {
  d.F[`${CASA}/.claude.json`] = JSON.stringify({ mcpServers: { x: { command: 'npx', args: ['@playwright/mcp'] } } });
  d.F['~/.claude.json'] = JSON.stringify({ mcpServers: { deWindows: {} } });
  d.F[`${CASA}/.claude/agents/revisor.md`] = 'name: revisor\ndescription: mira';
  Object.assign(D.fs, {
    readdir: async (p: string) => (p === `${CASA}/.claude/agents` ? [{ name: 'revisor.md', isFile: true }] : []),
    stat: async () => ({ isDirectory: false })
  });
  await con({ windows: WIN, Ubuntu: UBU }, [{ path: CASA + '\\demo' }], {}, { cuentas: [{ cuenta: 'a', slug: 'a', estado: 'ok', desde: 1 }] });
  await cargarRoles('wsl:Ubuntu');
  const t = tarea({ rol: 'revisor', detalle: 'mirá "C:\\Mis Fotos\\a.png" y \\\\wsl.localhost\\Ubuntu\\srv\\b\\c.txt' });
  planificar();
  await asentar();
  const p = d.procs[0]!;
  assert.deepEqual([p.exe, p.o], ['claude', { cwd: '/home/ana/demo', distro: 'Ubuntu' }]);
  assert.equal(tras(p.args, '--agent'), 'revisor');
  assert.equal(tras(p.args, '--mcp-config'), '/mnt/c/Users/ana/.gestos/mcp-p0.json');
  assert.deepEqual(p.args.slice(p.args.indexOf('--add-dir') + 1), ['/mnt/c/Mis Fotos', '/srv/b']);
  const mcp = JSON.parse(d.F['~/.gestos/mcp-p0.json']!).mcpServers;
  assert.deepEqual(mcp, { x: { command: 'npx', args: ['@playwright/mcp', '--headless', '--isolated'] } });
  assert.doesNotMatch(p.entrada, /Sesiones de navegador ya iniciadas/);
  assert.match(tras(p.args, '--append-system-prompt')!, /formato de Linux/);
  assert.equal(t.entorno, 'wsl:Ubuntu');
});
test('una tarea sigue donde está su sesión aunque el proyecto cambie de entorno', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [{}]);
  const t = tarea({ sesion: 's', entorno: 'windows', estado: 'revisar' }),
    nueva = tarea({ entorno: 'windows', estado: 'nueva' });
  S.proyectos[0]!.entorno = 'wsl:Ubuntu';
  assert.deepEqual([entDe(t), entDe(nueva)], ['windows', 'wsl:Ubuntu']);
});
test('lo guardado por una versión anterior: el proyecto pasa a su distro y las sesiones de Windows se quedan', async () => {
  const t = { titulo: '', detalle: '', proyectoId: 'p0', rol: 'general', estado: 'revisar', creada: 1, act: 1 } as const;
  d.F['~/.claude/projects/C--x/vieja.jsonl'] = '';
  Object.assign(D.fs, { readdir: async (p: string) => (p === '~/.claude/projects' ? [{ name: 'C--x', isDirectory: true }] : []) });
  await con({ windows: WIN, Ubuntu: UBU }, [{ path: '\\\\wsl$\\ubuntu\\home\\ana\\demo' }], {}, {
    tareas: [
      { ...t, id: '1', sesion: 'vieja' },
      { ...t, id: '2', sesion: 'otra' }
    ]
  });
  assert.equal(S.proyectos[0]!.entorno, 'wsl:Ubuntu');
  assert.deepEqual(S.tareas.map(entDe), ['windows', 'wsl:Ubuntu']);
  assert.match(chat(), /demo0\*\*: Ubuntu \(WSL\)/);
});
test('si la distro no contesta, el proyecto queda sin entorno y se prueba en el próximo arranque', async () => {
  await con({ windows: WIN, Ubuntu: { falla: 'no respondió' } }, [{ path: CASA }]);
  assert.equal(S.proyectos[0]!.entorno, undefined);
  assert.equal(chat(), '');
});
test('entornoPara: un repo de WSL va a Windows solo si en su distro no hay claude y en Windows sí', async () => {
  await con({ windows: WIN, Ubuntu: { git: '/usr/bin/git' } });
  assert.equal(await entornoPara(CASA), 'windows');
  await con({ windows: {}, Ubuntu: { git: '/usr/bin/git' } });
  assert.equal(await entornoPara(CASA), 'wsl:Ubuntu');
  assert.equal(await entornoPara('C:\\x'), 'windows');
});
test('agregar_proyecto detecta el entorno, acepta rutas de Linux y valida', async () => {
  await con({ windows: WIN, Ubuntu: { ...UBU, git: '' }, Debian: UBU });
  d.F[CASA + '\\demo'] = d.F['C:\\demo'] = '';
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: '/home/ana/demo/' }), 'ok');
  assert.deepEqual([S.proyectos[0]!.nombre, S.proyectos[0]!.path, S.proyectos[0]!.entorno], ['demo', CASA + '\\demo', 'wsl:Ubuntu']);
  assert.match(chat(), /No encontré git en Ubuntu \(WSL\)/);
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: '\\\\wsl$\\Ubuntu\\home\\ana\\demo' }), 'Ese proyecto ya está.');
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: CASA + '\\demo2' }))!, /No existe esa carpeta/);
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: 'demo' }))!, /ruta absoluta/);
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: 'C:\\demo', entorno: 'wsl:Nada' }))!, /Hay: windows, wsl:Ubuntu, wsl:Debian/);
  d.F[CASA + '\\otro'] = '';
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: CASA + '\\otro', entorno: 'wsl:Debian' }))!, /no se ve esa carpeta/);
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: 'C:\\demo', entorno: 'ubuntu' }), 'ok');
  assert.deepEqual([S.proyectos[1]!.path, S.proyectos[1]!.entorno], ['C:\\demo', 'wsl:Ubuntu']);
});
test('el git de un proyecto de Windows que trabaja en WSL corre en la distro, en /mnt', async () => {
  const L: [string, string | undefined][] = [];
  d.ejecuta((c, o) => (L.push([c, o.input]), {}));
  await git({ ruta: "C:\\Mis d'emos", distro: 'Ubuntu' }, ['status']);
  await git({ ruta: '\\\\wsl.localhost\\Debian\\srv', distro: '' }, ['status']);
  await git({ ruta: 'C:\\demo', distro: '' }, ['status']);
  assert.equal(L[0]![0], 'wsl.exe -d Ubuntu --exec sh -s');
  assert.match(L[0]![1]!, /cd '\/mnt\/c\/Mis d'\\''emos' \|\| exit 125\nexec 'git' 'status'/);
  assert.equal(L[1]![0], 'wsl.exe -d Debian --exec sh -s');
  assert.deepEqual(L[2], ['git -C "C:\\demo" status', undefined]);
});
test('el worktree de una tarea de WSL se crea con rutas de Linux', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [{ entorno: 'wsl:Ubuntu' }]);
  const L: string[] = [];
  d.ejecuta((_, o) => (L.push(o.input || ''), {}));
  const t = tarea({ ticket: '7', usarWt: true });
  planificar();
  await asentar();
  // Primero anota el commit en que arranca, para el comité; después crea el worktree.
  assert.match(L[0]!, /cd '\/mnt\/c\/demo' \|\| exit 125\nexec 'git' '--no-replace-objects' 'rev-parse' '--verify' '-q' 'HEAD\^\{commit\}'/);
  assert.match(L[1]!, /'worktree' 'add' '\/mnt\/c\/demo\.wt\/7-arreglo' '-b' 'feature\/7-arreglo'/);
  assert.equal(t.worktree, 'C:\\demo.wt\\7-arreglo');
  assert.equal(d.procs[0]!.o.cwd, '/mnt/c/demo.wt/7-arreglo');
  assert.match(d.procs[0]!.entrada, /worktree \/mnt\/c\/demo\.wt\/7-arreglo,/);
});
test('si la carpeta no es un repo, arranca sin worktree y le pide al agente que cree el suyo', async () => {
  await con({ windows: WIN }, [{}]);
  d.ejecuta(c => (/worktree add/.test(c) ? { code: 128, stderr: 'fatal: not a git repository (or any of the parent directories): .git' } : {}));
  const t = tarea({ ticket: '7', usarWt: true });
  planificar();
  await asentar();
  assert.deepEqual([t.estado, t.error, t.worktree, t.usarWt, t.wtAgente], ['curso', null, undefined, false, 'feature/7-arreglo']);
  assert.equal(d.procs[0]!.o.cwd, 'C:\\demo');
  assert.match(d.procs[0]!.entrada, /no es un repo de git[\s\S]*git -C <repo> worktree add \.\.\/<repo>\.wt\/7-arreglo -b feature\/7-arreglo/);
  assert.ok(S.feed!.some(f => f.id === t.id && /no es un repo de git: arrancó sin worktree/.test(f.s)));
});
test('si el worktree falla por otra cosa, queda interrumpida con el motivo', async () => {
  await con({ windows: WIN }, [{}]);
  d.ejecuta(c => (/worktree add/.test(c) ? { code: 128, stderr: "fatal: a branch named 'feature/7-arreglo' already exists" } : {}));
  const t = tarea({ ticket: '7', usarWt: true });
  planificar();
  await asentar();
  assert.equal(t.estado, 'interrumpida');
  assert.match(t.error!, /No pude crear el worktree: .*already exists/);
  assert.equal(d.procs.length, 0);
});
test('abrir: acepta rutas de la distro y de Windows; rechaza otras', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [{ path: CASA, entorno: 'wsl:Ubuntu' }]);
  const abiertas: string[] = [];
  Object.assign(D, { shell: { openPath: async (r: string) => void abiertas.push(r) } });
  Object.assign(D.fs, { stat: async () => ({ isDirectory: false }) });
  const t = tarea({ estado: 'revisar' });
  const r = await abrirArchivos(['/home/ana/i.html', '/mnt/c/x/a.pdf', 'C:\\x\\b.md', '/home/ana/a&b.html', '/usr/bin/x'], t);
  assert.deepEqual(abiertas, [CASA + '\\i.html', 'C:\\x\\a.pdf', 'C:\\x\\b.md']);
  assert.match(r, /a&b\.html \(ruta no válida\); .*x \(ese tipo de archivo no se abre\)/);
  abiertas.length = 0;
  await abrirArchivos(['/home/ana/i.html', '\\\\servidor\\x\\i.html'], null);
  assert.deepEqual(abiertas, [], 'sin distro no se sabe de quién es, y otro equipo de la red nunca');
});
test('un artifact se lee con el claude de la distro y al agente le llega la ruta de Linux', async () => {
  await con({ windows: {}, Ubuntu: UBU }, [{}]);
  const L: unknown[][] = [];
  Object.assign(D, { artifact: { leer: async (...a: unknown[]) => (L.push(a), 'C:\\Users\\ana\\.gestos\\artifacts\\x.html') } });
  const t = tarea({ estado: 'esperando', sesion: 's' });
  await leerArtifacts(t, ['https://claude.ai/a/1']);
  assert.equal(L[0]![2], 'Ubuntu');
  await asentar();
  assert.match(d.procs[0]!.entrada, /→ \/mnt\/c\/Users\/ana\/\.gestos\/artifacts\/x\.html/);
});
test('si cambia el entorno general, el Orquestador empieza otra sesión con lo último que hablaron', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [], {}, { orq: 'vieja', orqHist: [{ id: '1', rol: 'vos', texto: 'lo de antes', t: 1 }] });
  pedirAlOrquestador('uno');
  assert.equal(tras(d.procs[0]!.args, '--resume'), 'vieja');
  d.procs[0]!.ev('close', 0);
  S.config.entorno = 'wsl:Ubuntu';
  pedirAlOrquestador('dos');
  assert.ok(!d.procs[1]!.args.includes('--resume'));
  assert.match(d.procs[1]!.entrada, /quedó en otro entorno[\s\S]*lo de antes/);
});
test('la terminal se abre en el entorno de la tarea, y no mientras trabaja', async () => {
  await con({ windows: WIN, Ubuntu: UBU }, [{}, { path: CASA, entorno: 'wsl:Ubuntu' }]);
  const a = tarea({ sesion: 's1', estado: 'revisar' }),
    b = tarea({ sesion: 's2', estado: 'revisar', proyectoId: 'p1' });
  assert.deepEqual([await abrirTerminal(a), await abrirTerminal(b)], ['', '']);
  assert.deepEqual(d.terminales, [
    ['C:\\c\\claude.exe', ['--resume', 's1'], 'C:\\demo', ''],
    ['C:\\c\\claude.exe', ['--resume', 's2'], '/home/ana', 'Ubuntu']
  ]);
  procs.set(a.id, null);
  assert.match(await abrirTerminal(a), /Está trabajando/);
  assert.match(await abrirTerminal(tarea({ estado: 'nueva' })), /no arrancó/);
});
test('lo que se arranca mientras se busca claude en WSL no queda como cortado', async t => {
  t.mock.method(globalThis, 'setInterval', () => 0);
  d.F['~/.gestos/state.json'] = JSON.stringify({
    ...base(),
    proyectos: [{ id: 'p0', nombre: 'demo', path: CASA }],
    efimeras: [{ id: 'vieja', proyectoId: '', pedido: 'a', estado: 'curso', creada: 1, act: 1 }]
  });
  d.hay({ windows: WIN, Ubuntu: UBU });
  const detectar = D.entorno.detectar;
  let contesta!: () => void;
  const espera = new Promise<void>(r => (contesta = r));
  Object.assign(D, { os: { homedir: async () => 'C:\\Users\\ana' }, entorno: { ...D.entorno, detectar: async (x: string) => (x && (await espera), detectar(x)) } });
  const carga = cargarTodo();
  await asentar();
  crearEfimera({ tipo: 'ephemeral', pedido: 'nueva' });
  await asentar();
  contesta();
  await carga;
  assert.deepEqual(S.efimeras!.map(e => e.estado), ['interrumpida', 'curso']);
});
test('notaEntorno no dice nada en Windows', () => {
  assert.equal(notaEntorno('windows'), '');
  detectados.clear();
  distros.length = 0;
});
