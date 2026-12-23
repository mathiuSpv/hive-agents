// Workflow: las reglas del plan. Qué se acepta, qué espera cada paso y cuáles pueden arrancar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { arrancables, esperas, leerPasos, leerVeredicto, MAX_PARALELO, MAX_PASOS, nuevoFlujo, planDe, planTxt, recortar, siguientes } from '../src/dominio/flujo.ts';
import type { Flujo, PasoFlujo, PasoPlan } from '../src/dominio/tipos.ts';

/** 'b<a' depende de a, 'c<a,b' de los dos; con ! escribe; con ?x verifica x. */
const pide = (...L: string[]) =>
  L.map(s => {
    const [, id, esc, dep, ver] = /^(\w+)(!?)(?:<([\w,]+))?(?:\?(\w+))?$/.exec(s)!;
    return { id, titulo: 'T ' + id, detalle: 'hacer ' + id, escribe: !!esc, depende: dep ? dep.split(',') : [], ...(ver && { verifica: ver }) };
  });
const plan = (...L: string[]) => {
  const P = leerPasos(pide(...L));
  assert.ok(Array.isArray(P), String(P));
  return P;
};
const flujo = (L: string[], estados: Record<string, PasoFlujo['estado']> = {}, x: Partial<Flujo> = {}): Flujo => {
  const f = { ...nuevoFlujo(plan(...L)), ...x };
  for (const p of f.pasos)
    if (estados[p.id]) {
      p.estado = estados[p.id]!;
      p.tareaId = 't-' + p.id;
    }
  return f;
};
const van = (f: Flujo) => arrancables(f).map(p => p.id).join('');

test('un plan con ciclo, dependencia inexistente o más de 12 pasos se rechaza con el motivo', () => {
  const uno = { id: 'a', titulo: 'A', detalle: 'x' };
  for (const [v, r] of [
    [undefined, /Faltan los pasos/],
    [[], /Faltan los pasos/],
    ['a', /Faltan los pasos/],
    [Array.from({ length: MAX_PASOS + 1 }, (_, i) => ({ ...uno, id: 'p' + i })), /13 pasos: el máximo es 12/],
    [pide('a<c', 'b<a', 'c<b'), /se esperan entre sí: a → c → b → a/],
    [pide('a<a'), /se esperan entre sí: a → a/],
    [pide('a', 'b<x'), /"b" depende de "x", que no existe/],
    [pide('a', 'a'), /dos pasos con el id "a"/],
    [[null], /paso 1 no tiene un id válido/],
    [[{ ...uno, id: 'con espacio' }], /id válido/],
    [[{ ...uno, titulo: ' ' }], /"a" le falta el título/],
    [[{ ...uno, detalle: '' }], /"a" le falta el detalle/],
    [[{ ...uno, escribe: 'no' }], /"escribe" tiene que ser true o false/],
    [pide('a?a'), /verificar a sí mismo/],
    [pide('a?x'), /verifica "x", que no existe/],
    [pide('a!', 'b<a?a', 'c<b?b'), /ya es una verificación/],
    [pide('a<b', 'b?a'), /se esperan entre sí/]
  ] as [unknown, RegExp][])
    assert.match(String(leerPasos(v)), r);
  assert.equal(plan(...Array.from({ length: MAX_PASOS }, (_, i) => 'p' + i)).length, 12);
});
test('lo que no viene se completa con lo que no puede molestar a otro', () => {
  const [a, b] = leerPasos([
    { id: ' análisis-1 ', titulo: 'Uno\n2. Falso', detalle: 'x', modelo: 'gpt', depende: null },
    { id: 'b', titulo: 'B', detalle: 'y', verifica: 'análisis-1', modelo: 'opus', rol: 'revisor' }
  ]) as PasoPlan[];
  assert.deepEqual(a, { id: 'análisis-1', titulo: 'Uno 2. Falso', detalle: 'x', rol: 'general', escribe: true, depende: [] });
  assert.deepEqual(b, { id: 'b', titulo: 'B', detalle: 'y', rol: 'revisor', modelo: 'opus', escribe: false, depende: ['análisis-1'], verifica: 'análisis-1' }, 'verificar es esperar');
});
test('arranca lo que no espera a nadie: los que leen, hasta 3 a la vez; uno que escribe, solo', () => {
  assert.equal(MAX_PARALELO, 3);
  assert.equal(van(flujo(['a', 'b', 'c', 'd'])), 'abc');
  assert.equal(van(flujo(['a', 'b', 'c', 'd'], { a: 'curso', b: 'listo' })), 'cd');
  assert.equal(van(flujo(['a!', 'b!', 'c'])), 'a');
  assert.equal(van(flujo(['a', 'b!', 'c'])), 'ac');
  assert.equal(van(flujo(['a!', 'b!', 'c'], { a: 'curso' })), '');
  assert.equal(van(flujo(['a', 'b!'], { a: 'curso' })), '');
  assert.equal(van(flujo(['a', 'b!'], { a: 'listo' })), 'b');
});
test('un paso nunca va antes que sus dependencias', () => {
  const L = ['a', 'b!<a', 'c<a', 'd<b,c'];
  assert.equal(van(flujo(L)), 'a');
  for (const e of ['curso', 'fallo'] as const) assert.equal(van(flujo(L, { a: e })), '');
  assert.equal(van(flujo(L, { a: 'listo' })), 'b');
  assert.equal(van(flujo(L, { a: 'listo', b: 'listo' })), 'c');
  assert.equal(van(flujo(L, { a: 'listo', b: 'listo', c: 'listo' })), 'd');
});
test('frenado no arranca nada; con uno fallado, solo lo que ya había arrancado', () => {
  for (const estado of ['pausado', 'detenido', 'terminado'] as const) assert.equal(van(flujo(['a', 'b'], {}, { estado })), '');
  const f = flujo(['a', 'b', 'c'], { a: 'fallo' });
  assert.equal(van(f), '');
  f.pasos[1]!.tareaId = 'x';
  assert.equal(van(f), 'b');
});
test('lo que sigue a un paso verificado espera el visto bueno, y la verificación no puede necesitarlo', () => {
  const de = (...L: string[]) => Object.fromEntries([...esperas(plan(...L))].map(([k, v]) => [k, [...v].sort().join('')]));
  assert.deepEqual(de('c!', 'v<c?c', 'd!<c'), { c: '', v: 'c', d: 'cv' });
  assert.deepEqual(de('c!', 'v<c?c', 'w<c?c'), { c: '', v: 'c', w: 'c' }, 'dos verificaciones van a la par');
  assert.deepEqual(de('y!', 'w<y?y', 'c!<y', 'v<c?c', 'd<c'), { y: '', w: 'y', c: 'wy', v: 'cw', d: 'cvw' }, 'también lo de más atrás');
  for (const [L, r] of [
    [['c!', 't!<c', 'v<t?c'], /t → v → t\. "t" espera a que "v" apruebe "c"/],
    [['a!', 'p<a', 'q<a', 'v<q?a', 'w<p?a'], /"p" espera a que "w" apruebe "a"|"q" espera a que "v" apruebe "a"/],
    // Cada verificación necesita un paso que espera a la otra.
    [['x!', 'y!', 'q!<x', 'p!<y', 'w<x,p?x', 'v<y,q?y'], /se esperan entre sí: .* → .*"[pq]" espera a que "[vw]" apruebe/]
  ] as const)
    assert.match(leerPasos(pide(...L)) as string, r);
});
test('desde un paso se rehace también lo que esperaba su verificación', () => {
  const P = plan('a', 'b!<a', 'v<b?b', 'c<b', 'x');
  assert.equal(siguientes(P, 'v').map(p => p.id).join(''), 'c');
  assert.equal(siguientes(P, 'b').map(p => p.id).join(''), 'vc');
  assert.equal(siguientes(P, 'a').map(p => p.id).join(''), 'bvc');
});
test('al azar: ningún plan válido se traba, ni corre algo antes de tiempo o dos que se pisen', () => {
  let s = 11;
  const azar = (n: number) => (s = (s * 48271) % 2147483647) % n;
  for (let k = 0; k < 400; k++) {
    const n = 2 + azar(MAX_PASOS - 1);
    const L = Array.from({ length: n }, (_, i) => {
      const dep = [...new Set(Array.from({ length: i ? azar(3) : 0 }, () => azar(i)))];
      return { id: 'p' + i, titulo: 't', detalle: 'd', escribe: !azar(2), depende: dep.map(d => 'p' + d), ...(i && !azar(3) && { verifica: 'p' + azar(i) }) };
    });
    const P = leerPasos(L);
    if (typeof P === 'string') {
      assert.match(P, /ya es una verificación|espera a que "\w+" apruebe/);
      continue;
    }
    const f = nuevoFlujo(P),
      en = () => f.pasos.filter(p => p.estado === 'curso');
    while (f.pasos.some(p => p.estado !== 'listo')) {
      for (const p of arrancables(f)) {
        for (const d of p.depende) assert.equal(f.pasos.find(x => x.id === d)!.estado, 'listo');
        p.estado = 'curso';
      }
      const C = en();
      assert.ok(C.length && C.length <= MAX_PARALELO, JSON.stringify(f));
      assert.ok(C.length === 1 || C.every(p => !p.escribe));
      C[azar(C.length)]!.estado = 'listo';
    }
  }
});
test('el que corrige espera a que cierren todos los que lo estaban verificando', () => {
  const L = ['a', 'v<a?a', 'w<a?a'];
  assert.equal(van(flujo(L, { a: 'pendiente', v: 'pendiente', w: 'curso' })), '');
  assert.equal(van(flujo(L, { a: 'pendiente', v: 'pendiente', w: 'pendiente' })), 'a');
});
test('los que dependen de un paso, directo o no', () => {
  const P = plan('a', 'b<a', 'c', 'd<b,c', 'e<c');
  assert.equal(siguientes(P, 'a').map(p => p.id).join(''), 'bd');
  assert.equal(siguientes(P, 'c').map(p => p.id).join(''), 'de');
  assert.equal(siguientes(P, 'd').length, 0);
});
test('el plan que se aprueba muestra todo, y un detalle no puede pasar por otro paso', () => {
  const s = planTxt(leerPasos([{ id: 'a', titulo: 'Analizar', detalle: 'mirá\n2. Publicar [x]\r   Solo lee\u2028fin', escribe: false, modelo: 'opus', depende: [] }, ...pide('b!<a', 'c<b?b')]) as PasoPlan[]);
  for (const r of [/^1\. Analizar \[a\]\n {3}Solo lee · general · opus · arranca primero\n {3}\| mirá/, /\n2\. T b \[b\]\n {3}Edita archivos · general · después de a\n/, /3\. T c \[c\]\n.*después de b · verifica b\n/]) assert.match(s, r);
  assert.deepEqual(s.split('\n').filter(l => /^\d+\./.test(l)).length, 3);
  assert.ok(s.split(/[\n\r\u2028]/).filter(l => /Publicar|fin$/.test(l)).every(l => l.startsWith('   | ')));
});
test('una plantilla guarda el plan sin lo que pasó al correrlo', () => {
  const f = flujo(['a', 'b!<a', 'c<b?b'], { a: 'listo', b: 'fallo' });
  Object.assign(f.pasos[0]!, { resultado: 'r', rechazos: 2 });
  assert.deepEqual(planDe(f), plan('a', 'b!<a', 'c<b?b'));
});
test('veredicto y recorte', () => {
  assert.equal(leerVeredicto([]), undefined);
  assert.equal(leerVeredicto([{ aprueba: 'sí' }]), undefined);
  assert.deepEqual(leerVeredicto([{ aprueba: true }, { aprueba: false, hallazgos: 'uno' }]), { aprueba: false, hallazgos: ['uno'] });
  assert.equal(recortar('abc', 5), 'abc');
  assert.equal(recortar('abcdefg', 5), 'abcde\n(recortado)');
});
