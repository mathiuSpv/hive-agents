import assert from 'node:assert/strict';
import test from 'node:test';
import { bloques, legible, limpiaSug, parseOrq, sacarEsc, sinBloques } from '../src/dominio/bloques.ts';
import { entradas, permLocal, recortar, sinNotas } from '../src/dominio/eventos.ts';
import type { Contexto } from '../src/dominio/tipos.ts';

const b = (t: string, o: unknown) => '```' + t + '\n' + (typeof o === 'string' ? o : JSON.stringify(o)) + '\n```';

test('bloques lee todos los válidos e ignora los rotos', () => {
  assert.deepEqual(
    bloques(`x ${b('equipo', { cerrar: ['a'] })} ${b('equipo', '{roto')} ${b('login', {})} ${b('equipo', { cerrar: ['b'] })}`, 'equipo'),
    [{ cerrar: ['a'] }, { cerrar: ['b'] }]
  );
  assert.deepEqual(bloques(null, 'voto'), []);
  assert.equal(sinBloques(`Listo. ${b('siguiente', { texto: 'x' })}`), 'Listo.');
});
test('sacarEsc normaliza la categoría y acepta JSON inválido', () => {
  assert.deepEqual(sacarEsc(b('escalar', { pregunta: ' ¿A? ', opciones: [1, 2, 3, 4, 5, 6, 7], categoria: ' DATOS ' })), {
    pregunta: '¿A?',
    contexto: '',
    opciones: ['1', '2', '3', '4', '5', '6'],
    categoria: 'datos'
  });
  assert.equal(sacarEsc(b('escalar', { pregunta: 'x', categoria: 'toString' }))?.categoria, '');
  assert.equal(sacarEsc(b('escalar', 'no es json'))?.pregunta, 'no es json');
  assert.equal(sacarEsc('nada'), null);
});
test('parseOrq acepta texto alrededor, filtra acciones inválidas y cae a texto plano', () => {
  const r = parseOrq('Acá va: {"respuesta":"ok","acciones":[{"tipo":"iniciar","tarea":"1"},null,{"x":1}],"siguiente":" a  b "} fin');
  assert.deepEqual(r, { respuesta: 'ok', siguiente: 'a b', acciones: [{ tipo: 'iniciar', tarea: '1' }] });
  assert.deepEqual(parseOrq('hola {'), { respuesta: 'hola {', acciones: [] });
  assert.equal(parseOrq(JSON.stringify({ acciones: Array(30).fill({ tipo: 'iniciar' }) })).acciones.length, 20);
});
test('legible traduce los bloques y saca la sugerencia', () => {
  assert.equal(
    legible(b('escalar', { pregunta: '¿Sigo?', categoria: 'datos', opciones: ['sí'] }) + b('siguiente', { texto: 'x' })),
    '**Consulta · Borrar o modificar datos:** ¿Sigo?\n\n1. sí'
  );
  assert.equal(limpiaSug('null'), null);
});
test('entradas relaciona cada herramienta con su resultado', () => {
  const cx: Contexto = { tools: {}, by: {} };
  const [e] = entradas(
    { type: 'assistant', _t: 5, message: { content: [{ type: 'tool_use', id: 'u', name: 'Bash', input: { command: 'ls\n -a' } }] } },
    cx
  );
  assert.equal(e?.s, 'Bash: ls -a');
  entradas(
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'u', content: [{ type: 'text', text: 'sale' }], is_error: true }] } },
    cx
  );
  assert.deepEqual([e?.out, e?.err, e?.t], ['sale', true, 5]);
  assert.equal(entradas({ type: 'assistant', parent_tool_use_id: 'p', message: { content: [{ type: 'text', text: 'sub' }] } }, cx).length, 0);
  assert.equal(recortar({ a: ['x'.repeat(7000)], b: 'x'.repeat(7000) }).b.length, 6002);
});
test('permLocal solo acepta lo que no sale de la máquina', () => {
  const bash = (command: string) => permLocal({ tool: 'Bash', input: { command } });
  assert.ok(permLocal({ tool: 'Edit', input: {} }) && bash('npm test'));
  for (const c of ['git  push', 'cd x && gh pr create', 'curl http://x', 'az login']) assert.ok(!bash(c), c);
  assert.ok(!permLocal({ tool: 'WebFetch', input: {} }));
});
test('sinNotas saca la nota de sesiones del pedido', () =>
  assert.equal(sinNotas('Hacé x\n\n(HiveAgents) Sesiones de navegador ya iniciadas…'), 'Hacé x'));
