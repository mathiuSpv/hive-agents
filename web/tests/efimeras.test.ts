// Ephemeral tasks: ciclo completo, fallos, lo que recibe el Orquestador y la carga de estados guardados.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { colEfi, efimera, retomarEfimeras } from '../src/dominio/efimeras.ts';
import { base, ponerEstado, ponerHome, procs, S } from '../src/dominio/estado.ts';
import { docEfi } from '../src/dominio/indice.ts';
import { snapshot } from '../src/dominio/prompts.ts';
import type { Efimera, Estado } from '../src/dominio/tipos.ts';
import { conectar } from '../src/puente/escritorio.ts';
import '../src/servicios/arranque.ts';
import { crearEfimera, detenerEfimera, finalizarEfimera, reintentarEfimera } from '../src/servicios/efimeras.ts';
import { guardar, guardarPendiente } from '../src/servicios/guardado.ts';
import { orq, pedirAlOrquestador } from '../src/servicios/orquestador.ts';
import { escritorioFalso, type ProcFalso } from './escritorio-falso.ts';

let d: ReturnType<typeof escritorioFalso>;
const asentar = (ms = 5) => new Promise<void>(r => setTimeout(r, ms));
const linea = (p: ProcFalso, o: object) => p.ev('stdout', JSON.stringify(o) + '\n');
async function termina(p: ProcFalso, result: string, x: object = {}) {
  linea(p, { type: 'result', result, ...x });
  p.ev('close', 0);
  await asentar();
}
async function nueva(pedido = 'Buscá X') {
  assert.equal(crearEfimera({ tipo: 'ephemeral', proyecto: 'demo', pedido }), 'ok');
  const e = S.efimeras!.at(-1)!;
  assert.deepEqual([e.estado, colEfi(e)], ['nueva', 'porhacer']);
  await asentar();
  return { e, p: d.procs.at(-1)! };
}
/** Un turno del Orquestador que pide esas acciones. Devuelve lo que contestó cada una. */
async function ordena(...acciones: object[]) {
  pedirAlOrquestador('dale');
  await termina(d.procs.at(-1)!, JSON.stringify({ respuesta: 'va', acciones }));
  return S.orqHist!.filter(m => m.resultados).at(-1)!.resultados;
}
const guardado = async () => {
  guardar();
  await guardarPendiente();
  return JSON.parse(d.F['~/.gestos/state.json']!) as Estado;
};
const avisos = () => (S.orqHist || []).filter(m => m.efi);

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  orq.ocupado = false;
  ponerHome('C:\\Users\\x');
  const e = base();
  ponerEstado({ ...e, proyectos: [{ id: 'p', nombre: 'demo', path: 'C:\\demo' }], config: { ...e.config, maxPar: 1 } });
});

test('se crea, trabaja, queda para revisar con todo el resultado y al finalizarla se borra', async () => {
  S.uso = { h5: 0.99 };
  procs.set('otra', null);
  const { e, p } = await nueva();
  assert.deepEqual([e.estado, colEfi(e)], ['curso', 'trabajando'], 'no espera lugar ni la frena el uso del plan');
  const i = p.args.indexOf('--disallowedTools');
  assert.deepEqual(p.args.slice(i + 1, i + 4), ['Edit', 'Write', 'NotebookEdit']);
  const largo = '# X\n\n' + 'detalle '.repeat(2000);
  await termina(p, largo);
  assert.deepEqual([e.estado, colEfi(e), e.resultado], ['revisar', 'revisar', largo.trim()]);
  assert.deepEqual([S.tareas.length, S.feed, d.procs.length, procs.size], [0, undefined, 1, 1], 'ni tarea, ni novedades, ni comité');
  assert.deepEqual(avisos().map(m => [m.texto, m.efi]), [['⚡ Ephemeral task lista: Buscá X', e.id]]);
  assert.equal((await guardado()).efimeras![0]!.resultado, largo.trim());
  finalizarEfimera(e);
  const g = await guardado();
  assert.deepEqual([g.efimeras, g.tareas], [[], []]);
  assert.ok(!JSON.stringify(g).includes('detalle detalle'));
});
test('si falla queda en Por hacer con el motivo, y se puede reintentar o borrar', async () => {
  const { e, p } = await nueva();
  p.ev('stderr', 'sin red');
  p.ev('close', 1);
  assert.deepEqual([e.estado, colEfi(e), e.error], ['interrumpida', 'porhacer', 'sin red']);
  assert.match(avisos()[0]!.texto, /sin terminar: Buscá X$/);
  assert.equal(reintentarEfimera(e), true);
  await asentar();
  assert.deepEqual([e.estado, e.error], ['curso', undefined]);
  await termina(d.procs.at(-1)!, 'límite alcanzado', { is_error: true });
  assert.deepEqual([e.estado, e.error], ['interrumpida', 'límite alcanzado']);
  reintentarEfimera(e);
  await asentar();
  await termina(d.procs.at(-1)!, '');
  assert.equal(e.error, 'Terminó sin dar una respuesta.');
  reintentarEfimera(e);
  await asentar();
  await termina(d.procs.at(-1)!, 'Está en y');
  assert.deepEqual([e.estado, e.error, e.resultado], ['revisar', undefined, 'Está en y']);
  assert.equal(avisos().length, 1, 'un solo aviso por tarjeta');
  assert.equal(reintentarEfimera(e), false);
});
test('detenerla o borrarla corta el proceso y lo que llegue después no cuenta', async () => {
  const { e, p } = await nueva();
  assert.equal(detenerEfimera(e), true);
  assert.equal(p.muertes, 1);
  p.ev('close', -1);
  assert.deepEqual([e.estado, e.error, avisos().length], ['interrumpida', 'La detuviste.', 0]);
  assert.equal(detenerEfimera(e), false);
  const otra = await nueva('Otra');
  finalizarEfimera(otra.e);
  assert.equal(otra.p.muertes, 1);
  await termina(otra.p, 'tarde');
  assert.deepEqual([S.efimeras!.map(x => x.id), avisos().length], [[e.id], 0]);
});
test('si se la detiene o se la borra mientras prepara el arranque, no arranca', async () => {
  for (const corta of [detenerEfimera, finalizarEfimera]) {
    let seguir = () => {};
    d.frenarLectura(new Promise<void>(r => (seguir = r)));
    crearEfimera({ tipo: 'ephemeral', pedido: 'X' });
    const e = S.efimeras!.at(-1)!;
    await asentar();
    corta(e);
    seguir();
    await asentar();
    assert.equal(d.procs.length, 0);
    assert.notEqual(e.estado, 'curso');
  }
  assert.equal(S.efimeras!.length, 1);
});
test('el Orquestador recibe el resultado, pide completo el que no entra y las maneja por id', async () => {
  const { e: corta, p } = await nueva('Corta');
  const texto = 'r'.repeat(3000);
  await termina(p, texto);
  const { e: larga, p: p2 } = await nueva('Larga');
  await termina(p2, 'L'.repeat(9000) + 'FIN');
  const ve = () => Object.fromEntries((JSON.parse(snapshot()).ephemeral?.tarjetas || []).map((x: { id: string }) => [x.id, x])) as Record<string, any>;
  assert.equal(ve()[corta.id].resultado, texto);
  assert.match(ve()[larga.id].resultado_recortado, /9003/);
  assert.deepEqual(JSON.parse(snapshot()).tareas, []);

  assert.deepEqual(await ordena({ tipo: 'leer_ephemeral', tarea: larga.id.slice(0, 8) }), ['ok']);
  await asentar(80);
  assert.match(d.procs.at(-1)!.entrada, /L{9000}FIN/);
  await termina(d.procs.at(-1)!, '{"respuesta":"leído","acciones":[]}');

  const { e: viva, p: p3 } = await nueva('Viva');
  assert.deepEqual(await ordena({ tipo: 'hecha', tarea: viva.id }, { tipo: 'detener', tarea: viva.id }), [
    'Es una Ephemeral task: se cierra con finalizar_ephemeral.',
    'ok'
  ]);
  p3.ev('close', -1);
  assert.equal(viva.estado, 'interrumpida');
  assert.deepEqual(await ordena({ tipo: 'iniciar', tarea: viva.id }, { tipo: 'finalizar_ephemeral', tarea: corta.id }, { tipo: 'finalizar_ephemeral', tarea: 'nada' }), [
    'ok',
    'ok',
    'No existe esa Ephemeral task.'
  ]);
  assert.equal(efimera(corta.id), undefined);
  assert.equal(viva.estado, 'curso');
});
test('carga un estado con el formato anterior y corta lo que quedó corriendo', () => {
  const viejo = {
    ...base(),
    efiRec: [
      { id: 'efi-aaaaaaaa', proyectoId: 'p', pedido: 'Vieja', resultado: 'Está en **y**', t: 5 },
      { pedido: 'Sin id', resultado: 'No terminó: sin red', t: 6 }
    ],
    orqHist: [
      { id: 'm1', rol: 'orq', texto: '⚡ **Ephemeral task**: Z\n\n⏳ Trabajando…', efi: 'efi-cccccccc', t: 7 },
      { id: 'm2', rol: 'orq', texto: '⚡ **Ephemeral task**: Vieja\n\nEstá en **y**', t: 8 }
    ]
  };
  ponerEstado(JSON.parse(JSON.stringify(viejo)));
  retomarEfimeras();
  const [a, b] = S.efimeras!;
  assert.deepEqual([a!.id, a!.estado, a!.resultado, a!.act], ['efi-aaaaaaaa', 'revisar', 'Está en **y**', 5]);
  assert.deepEqual([b!.estado, b!.error, !!b!.id], ['interrumpida', 'sin red', true]);
  assert.equal(S.efiRec, undefined);
  assert.equal(efimera('efi-aaaaaaaa'), a);
  assert.match(S.orqHist![0]!.texto, /Se cortó al cerrar HiveAgents/);
  assert.equal(S.orqHist![1]!.texto, viejo.orqHist[1]!.texto);
  S.efimeras!.push({ ...a!, id: 'x', estado: 'curso' } as Efimera);
  retomarEfimeras();
  assert.deepEqual([S.efimeras!.length, efimera('x')!.estado, efimera('x')!.error], [3, 'interrumpida', 'Se cortó al cerrar HiveAgents.']);
  ponerEstado(base());
  retomarEfimeras();
  assert.equal(S.efimeras, undefined);
});
test('en el índice no figura como tarea hecha', () => {
  const x = docEfi({ id: 'x', proyectoId: '', pedido: 'Buscá X', estado: 'revisar', creada: 1, act: 2, resultado: 'y' });
  assert.deepEqual([x.estado, x.origen, x.resumen], ['Ephemeral task', 'ephemeral', 'y']);
});
