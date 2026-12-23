import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import type { Evento } from '../src/base/eventos.ts';
import { oir } from '../src/base/bus.ts';
import { base, ponerEstado, S, vivos } from '../src/dominio/estado.ts';
import type { Tarea } from '../src/dominio/tipos.ts';
import { args, fallaPorPermiso, lanzarClaude, RES_GRACIA, SALIDA_GRACIA, sueltos, type FinClaude } from '../src/puente/claude.ts';
import { conectar, D } from '../src/puente/escritorio.ts';
import { anotarLinea, escribirEstado, leerEstado, volcarRegistros } from '../src/puente/persistencia.ts';
import { cargarLog, guardar, marca } from '../src/servicios/guardado.ts';
import { aprobados, escritorioFalso } from './escritorio-falso.ts';

const EST = '~/.gestos/state.json';
const tarea = (id: string) => ({ id, titulo: 't', detalle: '', proyectoId: 'p', rol: 'general', estado: 'nueva', creada: 1, act: 1 }) as Tarea;

test('leerEstado: sin archivo, con archivo y con un archivo dañado', async () => {
  const d = escritorioFalso();
  assert.equal(await conectar(), true);
  assert.deepEqual(await leerEstado(), {});
  d.F[EST] = '{"version":1}';
  assert.deepEqual(await leerEstado(), { datos: { version: 1 } });
  d.F[EST] = '{roto';
  assert.deepEqual(await leerEstado(), { ilegible: true });
  assert.deepEqual(
    Object.keys(d.F)
      .filter(k => k.includes('.bak-'))
      .map(k => d.F[k]),
    ['{roto']
  );
});
test('si state.json existe pero no se puede leer o copiar, no arranca vacío ni lo pisa', async () => {
  const d = escritorioFalso({ [EST]: '{"tareas":[1]}' });
  await conectar();
  const { readFile, copyFile } = D.fs;
  const enUso = async () => Promise.reject(new Error('EIO: lo está usando otro proceso'));
  D.fs.readFile = enUso;
  await assert.rejects(leerEstado(), /lo está usando otro proceso/);
  await assert.rejects(escribirEstado({ tareas: [] }));
  assert.equal(d.F[EST], '{"tareas":[1]}');
  Object.assign(D.fs, { readFile, copyFile: enUso });
  d.F[EST] = '{roto';
  await assert.rejects(leerEstado(), /lo está usando otro proceso/);
  await assert.rejects(escribirEstado({ tareas: [] }));
  assert.equal(d.F[EST], '{roto');
  D.fs.copyFile = copyFile;
  d.F[EST] = '';
  assert.deepEqual(await leerEstado(), { ilegible: true });
  await escribirEstado({ tareas: [] });
  assert.deepEqual(JSON.parse(d.F[EST]!), { tareas: [] });
});
test('escribirEstado pasa por un temporal y omite los campos con _', async () => {
  const d = escritorioFalso();
  await conectar();
  await escribirEstado({ a: 1, _b: 2, tareas: [{ id: 'x', _det: true }] });
  assert.deepEqual(d.llamadas, [`write ${EST}.tmp`, `rename ${EST}.tmp ${EST}`]);
  assert.deepEqual(JSON.parse(d.F[EST]!), { a: 1, tareas: [{ id: 'x' }] });
});
test('dos guardados seguidos no se pisan y queda el último', async () => {
  const d = escritorioFalso();
  await conectar();
  const escribir = D.fs.writeFile;
  let juntas = 0,
    maximo = 0;
  D.fs.writeFile = async (p, s) => {
    maximo = Math.max(maximo, ++juntas);
    await new Promise(r => setTimeout(r, 20));
    juntas--;
    return escribir(p, s);
  };
  await Promise.all([1, 2, 3, 4].map(n => escribirEstado({ n })));
  assert.equal(maximo, 1);
  assert.deepEqual(JSON.parse(d.F['~/.gestos/state.json']!), { n: 4 });
  assert.equal(d.llamadas.filter(l => l.startsWith('rename')).length, 2); // el primero y uno por todos los que esperaban
  D.fs.writeFile = () => Promise.reject(new Error('disco lleno'));
  await assert.rejects(escribirEstado({ n: 5 }), /disco lleno/);
  D.fs.writeFile = escribir;
  await escribirEstado({ n: 6 });
  assert.deepEqual(JSON.parse(d.F['~/.gestos/state.json']!), { n: 6 });
});
test('los registros se juntan y se agregan en orden', async () => {
  const d = escritorioFalso();
  await conectar();
  for (const l of ['1', '2']) anotarLinea('a', l);
  anotarLinea('b', '3');
  await volcarRegistros();
  anotarLinea('a', '4');
  await volcarRegistros();
  assert.equal(d.F['~/.gestos/logs/a.jsonl'], '1\n2\n4\n');
  assert.equal(d.F['~/.gestos/logs/b.jsonl'], '3\n');
});
test('guardar junta los pedidos seguidos en una sola escritura', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = escritorioFalso();
  await conectar();
  ponerEstado(base());
  guardar();
  t.mock.timers.tick(200);
  S.orq = 'x';
  guardar();
  t.mock.timers.tick(299);
  assert.deepEqual(d.llamadas, []);
  t.mock.timers.tick(1);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(d.llamadas.length, 2);
  assert.equal(JSON.parse(d.F[EST]!).orq, 'x');
});
test('cargarLog recupera la actividad, tolera líneas rotas y avisa', async () => {
  const d = escritorioFalso({ '~/.gestos/logs/c1.jsonl': '{"type":"gestos","k":"yo","s":"hola","t":5}\nrota\n' });
  await conectar();
  const avisos: string[] = [];
  oir('registroCargado', id => avisos.push(id));
  const t = tarea('c1');
  marca(t, 'sis', 'después');
  await cargarLog(t);
  assert.deepEqual(
    vivos.get('c1')?.map(e => e.s),
    ['hola', 'después']
  );
  assert.deepEqual(avisos, ['c1']);
  assert.match(d.F['~/.gestos/logs/c1.jsonl']!, /después/);
});
test('args: orden de los argumentos en una sesión nueva y al retomar', () => {
  const o = { sesion: 's', modelo: 'opus', sistema: 'sis', nombre: 'n', modo: 'acceptEdits', permisos: ['A', 'B'], dirs: ['d'] };
  const prefijo = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none'];
  const nativas = ['ScheduleWakeup', 'CronCreate', 'CronDelete', 'CronList', 'Workflow', 'RemoteTrigger', 'Skill(loop)', 'Skill(loop *)', 'Skill(schedule)', 'Skill(schedule *)'];
  const fin = ['--permission-mode', 'acceptEdits', '--allowedTools', 'A', 'B', '--disallowedTools', ...nativas, '--add-dir', 'd'];
  assert.deepEqual(args({ ...o, nueva: true }), [
    ...prefijo,
    ...['--session-id', 's', '--model', 'opus', '--append-system-prompt', 'sis', '-n', 'n'],
    ...fin
  ]);
  assert.deepEqual(args({ ...o, nueva: false }), [...prefijo, '--resume', 's', '--model', 'opus', ...fin]);
  assert.ok(args({ ...o, nueva: true, modo: 'skip' }).includes('--dangerously-skip-permissions'));
});

const RAROS = [
  `s=a1\ncase "$s" in a*) echo 'fin (a)';; esac`,
  `f() { echo "$1"; }\ncat <<'EOF' > x.txt\nhola (x), "y" \\n $s ñandú\nEOF\nf 'a b' && echo $(echo c)`,
  'echo a) Edit Bash, b',
  'dir C:\\\\x\\y | sed "s/\\\\/\\//g" \\\n  && echo \x1e'
];
test('args: un comando aprobado va entero en --settings, sin tocar --allowedTools ni los bloqueos', () => {
  const a = args({ sesion: 's', nueva: false, permisos: ['Bash(git status *)'], exactos: [...RAROS.map(c => `Bash(${c})`), 'PowerShell(ls (x))', 'WebFetch'], denegar: ['Bash(*git push*)'] });
  assert.deepEqual(a.slice(a.indexOf('--allowedTools') + 1, a.indexOf('--settings')), ['Bash(git status *)', 'WebFetch']);
  assert.deepEqual(aprobados(a), [...RAROS.map(c => `Bash(${c})`), 'PowerShell(ls (x))']);
  assert.equal(a[a.indexOf('--disallowedTools') + 1], 'Bash(*git push*)');
  assert.equal(args({ sesion: 's', nueva: false, permisos: ['A'] }).includes('--settings'), false);
});
test('el hook de un comando aprobado acepta ese comando y ningún otro', { skip: spawnSync('sh', ['-c', 'exit 0']).status !== 0 && 'no hay sh' }, () => {
  const responde = (aprobado: string, pedido: string) => {
    const a = args({ sesion: 's', nueva: false, exactos: [`Bash(${aprobado})`] }),
      h = JSON.parse(a[a.indexOf('--settings') + 1]!).hooks.PermissionRequest[0].hooks[0].command as string;
    const r = spawnSync('sh', ['-c', h], { input: JSON.stringify({ tool_name: 'Bash', tool_input: { description: 'x', command: pedido, timeout: 5 } }), encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim() ? JSON.parse(r.stdout).hookSpecificOutput.decision.behavior : '';
  };
  for (const c of RAROS) {
    assert.equal(responde(c, c), 'allow', c);
    for (const otro of [c + ' ', c + '\nrm x', 'rm x; ' + c, c.slice(0, -1), `echo '"command":${JSON.stringify(c)}'`]) assert.equal(responde(c, otro), '', otro);
  }
  assert.equal(responde('touch x*.txt', 'touch x1.txt'), '', 'un * no es un comodín');
});
test('fallaPorPermiso distingue un arranque que falló por los permisos', () => {
  for (const s of ['"Bash(x…" was read as a value of --allowedTools, not as a prompt', 'fork/exec claude.exe: The filename or extension is too long.', 'El nombre del archivo o la extensión es demasiado largo.', 'argument list too long']) assert.equal(fallaPorPermiso(s), true, s);
  for (const s of ['El proceso terminó con código 1.', 'API Error: prompt is too long', 'No conversation found with session ID: s']) assert.equal(fallaPorPermiso(s), false, s);
});

const lanzar = () => {
  const fines: FinClaude[] = [],
    evs: Evento[] = [];
  lanzarClaude({
    exe: 'claude',
    cwd: 'c',
    a: ['--resume', 'ses'],
    prompt: 'hola',
    alUso: () => {},
    onEvent: o => evs.push(o),
    onFin: f => fines.push(f)
  });
  return { fines, evs };
};
test('lanzarClaude arma las líneas partidas y termina una sola vez', async () => {
  const d = escritorioFalso();
  await conectar();
  const { fines, evs } = lanzar(),
    p = d.procs[0]!;
  p.ev('stdout', '{"type":"a"}\n{"ty');
  p.ev('stdout', 'pe":"b"}\nno es json\n{"type":"c"}');
  p.ev('stderr', 'ups');
  p.ev('close', 3);
  p.ev('close', 3);
  assert.deepEqual(
    evs.map(e => e.type),
    ['a', 'b', 'c']
  );
  assert.deepEqual(fines, [{ code: 3, err: 'ups', suelto: false }]);
});
test('un claude que sigue vivo después del result no frena el turno y se cierra solo', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const d = escritorioFalso();
  await conectar();
  const { fines } = lanzar(),
    p = d.procs[0]!;
  p.ev('stdout', '{"type":"result","result":"ok"}\n');
  t.mock.timers.tick(RES_GRACIA - 1);
  assert.equal(fines.length, 0);
  t.mock.timers.tick(1);
  assert.deepEqual(fines, [{ code: 0, err: '', suelto: true }]);
  assert.ok(sueltos.has('ses'));
  t.mock.timers.tick(SALIDA_GRACIA);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  assert.equal(p.muertes, 1);
  p.ev('close', 0);
  assert.equal(sueltos.has('ses'), false);
  assert.equal(fines.length, 1);
});
