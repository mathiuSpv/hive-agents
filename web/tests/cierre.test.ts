// Cierre de tareas con git de verdad. El puente falso imita un Windows sin git: lo que va a wsl.exe corre en el sh de esta máquina.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import { oir } from '../src/base/bus.ts';
import { ponerSistema } from '../src/base/sistema.ts';
import { base, ponerEstado, procs, S } from '../src/dominio/estado.ts';
import type { Tarea } from '../src/dominio/tipos.ts';
import { conectar } from '../src/puente/escritorio.ts';
import '../src/servicios/arranque.ts';
import { encolar } from '../src/dominio/tareas.ts';
import { cerrar, pendGit } from '../src/servicios/cierre.ts';
import { comite } from '../src/servicios/comite.ts';
import { orq, pedirAlOrquestador } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { escritorioFalso } from './escritorio-falso.ts';

const skip = process.platform === 'win32' && 'necesita sh y git de Linux';
const RAIZ = mkdtempSync(join(tmpdir(), 'cierre-'));
after(() => rmSync(RAIZ, { recursive: true, force: true }));
const CASA = join(RAIZ, 'casa'),
  BIN = join(CASA, '.local/bin');
mkdirSync(BIN, { recursive: true });
writeFileSync(join(CASA, '.profile'), `PATH="${BIN}:$PATH"\n`);
const ENV = {
  PATH: process.env.PATH,
  HOME: CASA,
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'a',
  GIT_AUTHOR_EMAIL: 'a@x.test',
  GIT_COMMITTER_NAME: 'a',
  GIT_COMMITTER_EMAIL: 'a@x.test'
};
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, env: ENV, stdio: 'pipe' }).toString();
const unc = (r: string, raiz = '\\\\wsl.localhost\\Ubuntu') => raiz + r.replace(/\//g, '\\');
/** Como guarda Go la ruta de un archivo que tocó la tarea. */
const tocado = (r: string) => r.replace(/\//g, '\\').toLowerCase();

let n = 0;
/** Un repo en main con un commit ya publicado. */
function repo() {
  const d = join(RAIZ, 'Repo ' + ++n),
    origen = join(RAIZ, `origen${n}.git`);
  execFileSync('git', ['init', '-q', '--bare', origen], { env: ENV });
  execFileSync('git', ['init', '-q', '-b', 'main', d], { env: ENV });
  writeFileSync(join(d, 'Uno.txt'), '1');
  git(d, 'add', '.');
  git(d, 'commit', '-qm', 'uno');
  git(d, 'remote', 'add', 'origin', origen);
  git(d, 'push', '-qu', 'origin', 'main');
  return d;
}
let d: ReturnType<typeof escritorioFalso>;
let sinGit = false;
let comandos: string[] = [];
const ventanas: { id: string; det: string[] }[] = [];
oir('cierrePendiente', (id, f) => ventanas.push({ id, det: f.det }));
const noEsta = { code: 1, stderr: "'git' is not recognized as an internal or external command,\r\noperable program or batch file.\r\n" };

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  orq.ocupado = false;
  sinGit = false;
  comandos = [];
  ventanas.length = 0;
  d.ejecuta((c, o) => {
    comandos.push(c);
    const m = /^wsl\.exe -d (\S+) --exec sh (-\w+)$/.exec(c);
    if (!m) return noEsta;
    if (m[1] !== 'Ubuntu') return { code: -1, stderr: 'There is no distribution with the supplied name.' };
    const r = spawnSync('/bin/sh', [m[2]!], { input: o.input, env: { ...ENV, ...(sinGit && { PATH: '/nada', HOME: '/nada' }) }, cwd: '/' });
    return { code: r.status ?? -1, stdout: r.stdout.toString(), stderr: r.stderr.toString() };
  });
});
function tarea(path: string, x: Partial<Tarea> = {}) {
  const e = base();
  ponerEstado({ ...e, proyectos: [{ id: 'p', nombre: 'demo', path }], config: { ...e.config, orqConfirma: false, autoChad: false } });
  const t: Tarea = {
    id: 'aaaaaaaa-' + ++n,
    nombre: 'Agent-AAA',
    titulo: 'arreglo',
    detalle: '',
    proyectoId: 'p',
    rol: 'general',
    estado: 'revisar',
    sesion: 's',
    creada: Date.now() - 60e3,
    act: 1,
    ...x
  };
  S.tareas.push(t);
  return t;
}
const asentar = (ms = 5) => new Promise<void>(r => setTimeout(r, ms));
/** La persona le dice al Orquestador que la dé por hecha. Devuelve lo que contestó la acción. */
async function cerrarPorChat(t: Tarea) {
  pedirAlOrquestador('dala por hecha');
  const p = d.procs.at(-1)!;
  const fin = JSON.stringify({ respuesta: 'va', acciones: [{ tipo: 'hecha', tarea: t.id }] });
  p.ev('stdout', JSON.stringify({ type: 'result', result: fin }) + '\n');
  p.ev('close', 0);
  for (let i = 0; i < 100 && !S.orqHist?.at(-1)?.resultados; i++) await asentar(20);
  return S.orqHist?.at(-1)?.resultados?.[0];
}

test('repo de WSL con cambios de la tarea: avisa, pregunta y no la marca', { skip }, async () => {
  const r = repo();
  writeFileSync(join(r, 'Uno.txt'), '2');
  writeFileSync(join(r, 'ajeno.txt'), 'x');
  d.toco(tocado(join(r, 'Uno.txt')));
  const t = tarea(unc(r));
  const f = await pendGit(t);
  assert.deepEqual(f?.items, ['commitear', 'pushear']);
  assert.match(f!.det[0]!, /^1 archivo sin commitear/);
  assert.match((await cerrarPorChat(t)) || '', /^No la marqué: le falta commitear, pushear/);
  assert.equal(t.estado, 'revisar');
  assert.deepEqual(
    ventanas.map(v => v.id),
    [t.id]
  );
  assert.ok(d.avisos.some(a => a.includes('arreglo') && a.includes('sin commitear')));
});
test('los archivos tocados coinciden aunque vengan como \\\\wsl.localhost, \\\\wsl$ o /home', { skip }, async () => {
  const r = repo();
  writeFileSync(join(r, 'Uno.txt'), '2');
  for (const raiz of ['\\\\wsl.localhost\\Ubuntu', '\\\\wsl$\\Ubuntu'])
    for (const ruta of ['', '\\\\wsl.localhost\\ubuntu', '\\\\wsl$\\ubuntu']) {
      d.toco(ruta + tocado(join(r, 'Uno.txt')));
      assert.match((await pendGit(tarea(unc(r, raiz))))?.det[0] || '', /^1 archivo sin commitear/, raiz + ' ' + ruta);
    }
});
test('en Linux, un archivo con comillas, barras, espacios y acentos en el nombre también cuenta', { skip }, async t0 => {
  const r = repo(),
    nombre = 'año "x" \\ d\'ana.txt';
  writeFileSync(join(r, nombre), 'x');
  ponerSistema('linux');
  t0.after(() => ponerSistema('windows'));
  d.ejecuta(c => {
    const x = spawnSync('/bin/sh', ['-c', c], { env: ENV, cwd: '/' });
    return { code: x.status ?? -1, stdout: x.stdout.toString(), stderr: x.stderr.toString() };
  });
  d.toco(join(r, nombre));
  assert.match((await pendGit(tarea(r)))?.det[0] || '', /^1 archivo sin commitear$/);
});
test('sin archivos registrados (editó por Bash) los cambios del repo se avisan igual', { skip }, async () => {
  const r = repo();
  writeFileSync(join(r, 'Uno.txt'), '2');
  const f = await pendGit(tarea(unc(r)));
  assert.deepEqual(f?.items, ['commitear', 'pushear']);
  assert.match(f!.det[0]!, /1 archivo sin commitear/);
  assert.deepEqual((await pendGit(tarea(unc(r), { sesion: null })))?.items, [], 'nunca arrancó: no pudo cambiar nada');
});
test('repo de WSL limpio: se marca hecha sin preguntar', { skip }, async () => {
  const t = tarea(unc(repo()), { creada: Date.now() + 60e3 });
  assert.equal(await cerrarPorChat(t), 'ok');
  assert.equal(t.estado, 'hecha');
  assert.deepEqual(ventanas, []);
});
test('commit sin push: lo avisa', { skip }, async () => {
  const r = repo();
  writeFileSync(join(r, 'Uno.txt'), '2');
  git(r, 'commit', '-qam', 'dos');
  const f = await pendGit(tarea(unc(r)));
  assert.deepEqual([f?.items, f?.det], [['pushear'], ['1 commit sin pushear']]);
});
test('rama publicada sin PR: pregunta a gh dentro de la distro y en la carpeta del repo', { skip }, async () => {
  const r = repo();
  git(r, 'switch', '-qc', 'feature/1');
  writeFileSync(join(r, 'Uno.txt'), '2');
  git(r, 'commit', '-qam', 'dos');
  git(r, 'push', '-qu', 'origin', 'feature/1');
  git(r, 'remote', 'set-url', 'origin', 'https://github.com/x/demo.git');
  const gh = (s: string) => {
    writeFileSync(join(BIN, 'gh'), '#!/bin/sh\n' + s);
    chmodSync(join(BIN, 'gh'), 0o755);
  };
  const t = tarea(unc(r));
  gh(`[ "$PWD" = "${r}" ] && echo 0`);
  assert.deepEqual((await pendGit(t))?.det, ['sin PR desde feature/1']);
  gh('echo 1');
  assert.deepEqual((await pendGit(t))?.items, []);
  gh('echo "no iniciaste sesión" >&2; exit 4');
  assert.deepEqual((await pendGit(t))?.det, ['no pude ver si hay PR desde feature/1']);
});
test('git ausente: no la marca, dice qué pasó y deja decidir', { skip }, async () => {
  sinGit = true;
  for (const ruta of [unc(repo()), 'C:\\demo', '\\\\wsl.localhost\\Otra\\home\\x']) {
    ventanas.length = 0;
    d.avisos.length = 0;
    const t = tarea(ruta);
    assert.match((await cerrarPorChat(t)) || '', /^No la marqué: no pude revisar git/, ruta);
    assert.equal(t.estado, 'revisar');
    assert.equal(ventanas.length, 1);
    assert.ok(d.avisos.some(a => /No pude revisar git/.test(a)));
  }
});
test('una carpeta que no es repo se cierra sin preguntar; una que no existe, no', { skip }, async () => {
  const suelta = join(RAIZ, 'suelta');
  mkdirSync(suelta, { recursive: true });
  const t = tarea(unc(suelta));
  assert.equal(await pendGit(t), null);
  assert.equal(await cerrarPorChat(t), 'ok');
  assert.equal(t.estado, 'hecha');
  const x = tarea(unc(join(RAIZ, 'borrada')));
  assert.notEqual(await cerrarPorChat(x), 'ok');
  assert.equal(x.estado, 'revisar');
});
test('el comité revisa si hay cambios o si git falló; nunca dice "sin cambios" a ciegas', { skip }, async () => {
  const revisa = async (ruta: string) => {
    const t = tarea(ruta, { creada: Date.now() + 60e3 });
    comite(t);
    for (let i = 0; i < 100 && t.comite?.estado === 'revisando' && !d.procs.length; i++) await asentar(20);
    const r = [t.comite?.estado, d.procs.length > 0];
    d.procs.length = 0;
    return r;
  };
  const r = repo();
  assert.deepEqual(await revisa(unc(r)), ['sin cambios', false]);
  writeFileSync(join(r, 'Uno.txt'), '2');
  assert.deepEqual(await revisa(unc(r)), ['revisando', true]);
  assert.deepEqual(await revisa('C:\\demo'), ['revisando', true]);
});
test('un mensaje que llega mientras se revisa git no se pierde: la tarea sigue', async () => {
  d.ejecuta(c => ({ stdout: c.includes('--is-inside-work-tree') ? 'true' : '' }));
  const t = tarea('C:\\demo', { creada: Date.now() + 60e3 });
  const revision = cerrar(t);
  encolar(t, 'Falta algo');
  await assert.rejects(revision, /volvió a trabajar/);
  assert.deepEqual([t.estado, t.mensaje], ['encola', 'Falta algo']);
});
test('tampoco se pierde si llega cuando el agente terminó de cerrar el trabajo', async () => {
  d.ejecuta(c => ({ stdout: c.includes('--is-inside-work-tree') ? 'true' : '' }));
  const t = tarea('C:\\demo', { creada: Date.now() + 60e3, estado: 'encola', cierre: true });
  S.config.comite = false;
  planificar();
  await asentar(60);
  d.procs[0]!.ev('stdout', JSON.stringify({ type: 'result', result: 'Cerrado' }) + '\n');
  d.procs[0]!.ev('close', 0);
  assert.equal(t.estado, 'revisar');
  encolar(t, 'Falta algo');
  await asentar(60);
  assert.deepEqual([t.estado, t.mensaje], ['encola', 'Falta algo']);
});
