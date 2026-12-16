// El shim real contra un gx_call falso, con la misma secuencia de respuestas y eventos que manda Go.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Escritorio } from '../src/puente/contrato.ts';

const llamadas: [id: number, m: string, a: unknown[]][] = [];
const w = {
  gx_call: async (id: number, m: string, a: string) => void llamadas.push([id, m, JSON.parse(a)]),
  addEventListener: () => {}
} as unknown as Window;
Object.assign(globalThis, { window: w });
await import('../src/shim.ts');
const D = (await w.claude!.use('desktop')) as Escritorio;
const ultima = () => llamadas.at(-1)!;
const tic = () => new Promise(r => setImmediate(r));

test('una llamada se resuelve o falla con lo que contesta Go', async () => {
  const a = D.fs.readFile('x');
  assert.deepEqual(ultima().slice(1), ['readFile', ['x', 'utf8']]);
  w.__gx.done(ultima()[0], true, 'texto');
  assert.equal(await a, 'texto');
  const b = D.fs.rm('y', { recursive: true });
  assert.deepEqual(ultima().slice(1), ['rm', ['y', true, false]]);
  w.__gx.done(ultima()[0], false, 'ENOENT: y');
  await assert.rejects(b, { message: 'ENOENT: y' });
  assert.equal(await w.claude!.use('otro'), null);
});
test('spawn entrega la salida, el cierre y el pid', async () => {
  const p = D.childProcess.spawn('claude', ['-p']);
  const [n, , a] = ultima(),
    id = a[0] as string,
    v: unknown[] = [];
  p.stdout.on('data', s => v.push(s));
  p.on('close', c => v.push(c));
  w.__gx.done(n, true, { pid: 42 });
  assert.equal(await p.pid, 42);
  w.__gx.ev(id, 'stdout', 'hola');
  w.__gx.ev(id, 'close', [0, null]);
  w.__gx.ev(id, 'stdout', 'tarde');
  assert.deepEqual(v, ['hola', 0]);
  p.kill();
  await tic();
  assert.deepEqual(ultima().slice(1), ['kill', [id]]);
});
test('si spawn falla avisa error y cierre', async () => {
  const p = D.childProcess.spawn('nada'),
    v: unknown[] = [];
  p.on('error', e => v.push(e.message));
  p.on('close', c => v.push(c));
  w.__gx.done(ultima()[0], false, 'no existe');
  assert.equal(await p.pid, null);
  assert.deepEqual(v, ['no existe', -1]);
});
test('el menú de la bandeja manda datos y guarda los clics acá', () => {
  let n = 0;
  D.tray.set({ toolTip: 'T', menu: [{ type: 'separator' }, { label: 'Abrir', click: () => n++ }] });
  assert.deepEqual(ultima().slice(1), [
    'tray',
    [
      '',
      'T',
      [
        { label: '', enabled: true, sep: true },
        { label: 'Abrir', enabled: true, sep: false }
      ]
    ]
  ]);
  w.__gx.tray(1);
  w.__gx.tray(0);
  assert.equal(n, 1);
});
test('al salir corre lo que registró la página y después avisa, aunque falle', async () => {
  w.__gx.salir();
  await tic();
  assert.equal(ultima()[1], 'salir');
  const pasos: string[] = [],
    cuantas = llamadas.length;
  let listo = () => {};
  D.app.alSalir(() => new Promise<void>(r => (listo = r)).then(() => void pasos.push('guardó')));
  w.__gx.salir();
  await tic();
  assert.equal(llamadas.length, cuantas);
  listo();
  await tic();
  assert.deepEqual([pasos, ultima()[1], llamadas.length], [['guardó'], 'salir', cuantas + 1]);
  D.app.alSalir(() => Promise.reject(new Error('x')));
  w.__gx.salir();
  await tic();
  assert.equal(llamadas.length, cuantas + 2);
});
test('una notificación manda la tarea y el clic vuelve a la página', () => {
  const v: string[] = [];
  D.notification.alTocar(id => v.push(id));
  D.notification.show({ body: 'hola', tareaId: 't1' });
  assert.deepEqual(ultima().slice(1), ['notify', ['hola', 't1']]);
  D.notification.show({ body: 'hola' });
  assert.deepEqual(ultima().slice(1), ['notify', ['hola', '']]);
  w.__gx.abrirTarea('4e6a0b9e');
  assert.deepEqual(v, ['4e6a0b9e']);
});
test('después de recargar no toma las respuestas que había pedido la página anterior', async () => {
  const antes = llamadas.map(l => l[0]);
  await new Promise(r => setTimeout(r, 5));
  await import('../src/shim.ts?recargada' as string);
  const E = (await w.claude!.use('desktop')) as Escritorio;
  let listo = false;
  const a = E.fs.readFile('nuevo').then(s => ((listo = true), s));
  for (const id of antes) w.__gx.done(id, true, 'de la anterior');
  await tic();
  assert.equal(listo, false);
  w.__gx.done(ultima()[0], true, 'nuevo');
  assert.equal(await a, 'nuevo');
});
