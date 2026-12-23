// Los servicios cuando HiveAgents corre en Linux: rutas, comandos, sesiones de navegador e instrucciones a los agentes.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { nomEnt } from '../src/dominio/entornos.ts';
import { base, claudeExe, ponerClaudeWin, ponerEstado, ponerHome, procs, roles, S } from '../src/dominio/estado.ts';
import type { Config, Efimera, Estado, Tarea } from '../src/dominio/tipos.ts';
import { conectar, D } from '../src/puente/escritorio.ts';
import { git, gitOk } from '../src/puente/git.ts';
import { ejecutarPlan } from '../src/servicios/acciones.ts';
import '../src/servicios/arranque.ts';
import { abrirArchivos, dirsAdjuntos } from '../src/servicios/archivos.ts';
import { prepararEntornos } from '../src/servicios/entornos.ts';
import { anotarLinea, volcarYa } from '../src/puente/persistencia.ts';
import { guardar } from '../src/servicios/guardado.ts';
import { orq, pedirAlOrquestador } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { pedirLogin } from '../src/servicios/sesiones.ts';
import { noPreguntar, preguntarAlCerrar } from '../src/vista/eventos.ts';
import { escritorioFalso } from './escritorio-falso.ts';

const LIN = { claude: '/home/ana/.local/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa: '/home/ana' };
let d: ReturnType<typeof escritorioFalso>;
const asentar = (ms = 10) => new Promise<void>(r => setTimeout(r, ms));
const chat = () => (S.orqHist || []).map(m => m.texto).join('\n');
const tras = (a: string[], k: string) => a[a.indexOf(k) + 1]!;

beforeEach(async () => {
  d = escritorioFalso({}, 'linux');
  await conectar();
  procs.clear();
  roles.length = 0;
  orq.ocupado = false;
  orq.mcp = null;
  ponerHome('/home/ana');
});
async function con(x: Partial<Estado> = {}, config: Partial<Config> = {}, hay: Partial<typeof LIN> = LIN) {
  d.hay({ windows: hay });
  const e = base();
  ponerEstado({ ...e, proyectos: [{ id: 'p0', nombre: 'demo', path: '/srv/Mi Demo' }], ...x, config: { ...e.config, comite: false, autoChad: false, panel: false, orqConfirma: false, ...config } });
  await prepararEntornos();
}
function tarea(x: Partial<Tarea> = {}) {
  const t: Tarea = { id: 'aaaaaaaa-1', nombre: 'Agent-AAA', titulo: 'arreglo', detalle: 'x', proyectoId: 'p0', rol: 'general', estado: 'encola', creada: 1, act: 1, ...x };
  S.tareas.push(t);
  return t;
}
async function accion(a: object) {
  const m = { id: 'm', rol: 'orq' as const, texto: '', t: 1, acciones: [a as { tipo: string }] };
  await ejecutarPlan(m, true);
  return (m as { resultados?: string[] }).resultados![0];
}

test('una tarea arranca con rutas de Linux y sin instrucciones de Windows', async () => {
  d.F['~/.claude.json'] = JSON.stringify({ mcpServers: { x: { command: 'npx', args: ['@playwright/mcp'] } } });
  await con();
  tarea();
  planificar();
  await asentar();
  const p = d.procs[0]!;
  assert.deepEqual([p.exe, p.o], [LIN.claude, { cwd: '/srv/Mi Demo' }]);
  assert.equal(tras(p.args, '--mcp-config'), '/home/ana/.gestos/mcp-p0.json');
  const sis = tras(p.args, '--append-system-prompt');
  assert.match(sis, /no uses headless:false, --headed ni "xdg-open"/);
  assert.doesNotMatch(sis, /Invoke-Item|"start"|WSL|Windows/);
  pedirAlOrquestador('hola');
  const o = d.procs[1]!,
    so = tras(o.args, '--append-system-prompt');
  assert.doesNotMatch(so, /PowerShell|"start"|WSL|windows|Windows/);
  assert.equal(o.o.cwd, '/home/ana');
  assert.match(o.entrada, /"carpeta": "\/srv\/Mi Demo"/);
  assert.ok(o.args.includes('Bash(git push *)') && o.args.includes('Bash(gh.exe *)'), 'también puede ser un WSL');
});
test('sin claude se avisa con el nombre del sistema, y el de repuesto es el de Linux', async () => {
  ponerClaudeWin('');
  await con({}, {}, { git: '/usr/bin/git' });
  assert.equal(nomEnt('windows'), 'Linux');
  assert.equal(claudeExe(), '/home/ana/.local/bin/claude');
  tarea();
  planificar();
  await asentar();
  assert.match(chat(), /No encontré Claude Code en Linux/);
});
test('agregar_proyecto distingue mayúsculas y solo acepta rutas absolutas de Linux', async () => {
  await con({ proyectos: [] });
  for (const r of ['/srv/demo', '/srv/Demo']) d.F[r] = '';
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: '/srv/demo/' }), 'ok');
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: '/srv/Demo' }), 'ok');
  assert.deepEqual(S.proyectos.map(p => [p.nombre, p.path]), [['demo', '/srv/demo'], ['Demo', '/srv/Demo']]);
  assert.equal(await accion({ tipo: 'agregar_proyecto', carpeta: '/srv//demo' }), 'Ese proyecto ya está.');
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: 'C:\\demo' }))!, /ruta absoluta/);
  assert.match((await accion({ tipo: 'agregar_proyecto', carpeta: '/srv/demo', entorno: 'wsl:Ubuntu' }))!, /Hay: linux\./);
});
test('git va por sh: nada de la carpeta ni de los argumentos se expande', async () => {
  const L: string[] = [];
  d.ejecuta(c => (L.push(c), {}));
  await git({ ruta: "/srv/d'emo $(id)", distro: '' }, ['log', '--format=%H `x`']);
  assert.deepEqual(L, [`git -C '/srv/d'\\''emo $(id)' log '--format=%H \`x\`'`]);
  d.ejecuta(() => ({ code: 127, stderr: 'sh: git: not found' }));
  await assert.rejects(gitOk({ ruta: '/srv', distro: '' }, ['status']), /git no está instalado en Linux/);
});
test('el worktree se crea al lado del repo', async () => {
  await con();
  const L: string[] = [];
  d.ejecuta(c => (L.push(c), {}));
  const t = tarea({ ticket: '7', usarWt: true });
  planificar();
  await asentar();
  // Primero anota el commit en que arranca, para el comité; después crea el worktree.
  assert.deepEqual(L.slice(0, 2), [`git -C '/srv/Mi Demo' --no-replace-objects rev-parse --verify -q 'HEAD^{commit}'`, `git -C '/srv/Mi Demo' worktree add '/srv/Mi Demo.wt/7-arreglo' -b feature/7-arreglo`]);
  assert.deepEqual([t.worktree, d.procs[0]!.o.cwd], ['/srv/Mi Demo.wt/7-arreglo', '/srv/Mi Demo.wt/7-arreglo']);
});
test('abrir: signos válidos en Linux sí, rutas relativas y de Windows no', async () => {
  await con();
  const abiertas: string[] = [];
  Object.assign(D, { shell: { openPath: async (r: string) => void abiertas.push(r) } });
  Object.assign(D.fs, { stat: async () => ({ isDirectory: false }) });
  const r = await abrirArchivos(['/home/ana/a&b (1).html', 'C:\\x\\b.md', 'a.html', '/usr/bin/x'], null);
  assert.deepEqual(abiertas, ['/home/ana/a&b (1).html']);
  assert.match(r, /b\.md \(ruta no válida\); a\.html \(ruta no válida\); \/usr\/bin\/x \(ese tipo/);
});
test('los adjuntos dan acceso a su carpeta, no a una que tenga la personal adentro', async () => {
  await con();
  const carpetas = ['/home/ana', '/home', '/srv/otra', '/srv/Mi Demo/src'];
  const hay = [...carpetas, '/home/ana/Fotos 1/a.png', '/tmp/x/b.txt', '/home/suelto.txt', '/srv/Mi Demo/c.ts'];
  Object.assign(D.fs, { stat: async (r: string) => (hay.includes(r) ? { isDirectory: carpetas.includes(r) } : Promise.reject(new Error('ENOENT'))) });
  const s = 'mirá "/home/ana/Fotos 1/a.png", /tmp/x/b.txt. También /srv/otra (y /home/suelto.txt) en /home, "/srv/Mi Demo/c.ts", /api/nada y src/a/b';
  assert.deepEqual(await dirsAdjuntos(s, { ruta: '/srv/Mi Demo', distro: '' }), ['/home/ana/Fotos 1', '/tmp/x', '/srv/otra']);
});
test('una sesión de navegador se guarda de forma que la pueda abrir el agente, con el navegador que haya', async () => {
  d.F['/usr/bin/chromium'] = '';
  d.F['~/.claude.json'] = JSON.stringify({ mcpServers: { x: { command: 'npx', args: ['@playwright/mcp'] } } });
  const abiertos: unknown[][] = [],
    copias: unknown[][] = [];
  Object.assign(D.browser, { launch: async (...a: unknown[]) => void abiertos.push(a), copiarPerfil: async (...a: unknown[]) => void copias.push(a) });
  await con({ cuentas: [{ cuenta: 'ana@x', slug: 'ana_x', estado: 'ok', desde: 1 }] });
  const L = pedirLogin({ tipo: 'abrir_login', cuenta: 'ana@x', urls: ['https://x.test'] } as Parameters<typeof pedirLogin>[0], null)!;
  await asentar();
  L.estado = 'hecha';
  const [exe, args] = abiertos[0] as [string, string[]];
  assert.equal(exe, '/usr/bin/chromium');
  assert.ok(args.includes('--user-data-dir=/home/ana/.gestos/sesiones/ana_x') && args.includes('--password-store=basic'));
  tarea();
  planificar();
  await asentar();
  const dir = '/home/ana/.gestos/pw/aaaaaaaa-1/ana_x';
  assert.deepEqual(copias, [['/home/ana/.gestos/sesiones/ana_x', dir]]);
  assert.match(d.procs[0]!.entrada, /launchPersistentContext\(<perfil>, \{executablePath: "\/usr\/bin\/chromium", headless: true\}\)/);
  const mcp = JSON.parse(d.F['~/.gestos/mcp-p0-aaaaaaaa-1.json']!).mcpServers.x.args;
  assert.deepEqual(mcp, ['@playwright/mcp', '--headless', '--executable-path', '/usr/bin/chromium', '--user-data-dir', dir]);
});
test('cerrar la ventana pregunta si hay algo sin guardar, y los registros salen igual', async () => {
  await con();
  await asentar(20);
  let n = 0,
    soltar = () => {};
  const e = { preventDefault: () => n++ } as unknown as BeforeUnloadEvent;
  preguntarAlCerrar(e);
  assert.equal(n, 0);
  Object.assign(D.fs, { writeFile: () => new Promise<void>(r => (soltar = r)) });
  guardar();
  preguntarAlCerrar(e);
  assert.equal(n, 1, 'espera su turno');
  await asentar();
  preguntarAlCerrar(e);
  assert.equal(n, 2, 'a medio escribir');
  soltar();
  await asentar();
  preguntarAlCerrar(e);
  assert.equal(n, 2);
  anotarLinea('a', 'uno');
  anotarLinea('b', 'dos');
  volcarYa();
  assert.deepEqual([d.F['~/.gestos/logs/a.jsonl'], d.F['~/.gestos/logs/b.jsonl']], ['uno\n', 'dos\n']);
});
test('cerrar la ventana pregunta solo si hay alguien trabajando', () => {
  let n = 0;
  const e = { preventDefault: () => n++ } as unknown as BeforeUnloadEvent;
  preguntarAlCerrar(e);
  assert.equal(n, 0);
  procs.set('a', null);
  preguntarAlCerrar(e);
  assert.equal(n, 1);
  procs.clear();
  orq.ocupado = true;
  preguntarAlCerrar(e);
  assert.equal(n, 2, 'el Orquestador también es alguien');
  orq.ocupado = false;
  S.efimeras = [{ estado: 'curso' } as Efimera];
  preguntarAlCerrar(e);
  assert.equal(n, 3, 'y una Ephemeral task');
  S.efimeras = [];
  const loop = { hasta: 'x', ritmo: 'intervalo' as const, cadaMin: 10, max: 5, estado: 'activo' as const, vuelta: 1, sinAvance: 0, fallas: 0, proxima: Date.now() + 6e5, hist: [] };
  S.tareas = [{ id: 'l', estado: 'encola', loop } as unknown as Tarea];
  preguntarAlCerrar(e);
  assert.equal(n, 4, 'y un loop que espera su próxima vuelta');
  S.tareas[0]!.loop!.estado = 'pausado';
  preguntarAlCerrar(e);
  assert.equal(n, 4, 'en pausa no');
  S.tareas[0]!.loop!.estado = 'activo';
  noPreguntar();
  preguntarAlCerrar(e);
  assert.equal(n, 4, 'ya eligió Salir');
});
