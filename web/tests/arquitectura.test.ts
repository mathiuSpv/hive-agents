// Reglas de las capas: qué puede importar cada una, sin ciclos ni archivos sin revisar por TypeScript.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import test from 'node:test';

const SRC = join(import.meta.dirname, '../src');
const PERMITE: Record<string, string[]> = {
  base: [],
  dominio: ['base'],
  puente: ['base'],
  servicios: ['base', 'dominio', 'puente'],
  vista: ['base', 'dominio', 'servicios']
};
const archivos = globSync('**/*.ts', { cwd: SRC }).sort();
const texto = new Map(archivos.map(f => [f, readFileSync(join(SRC, f), 'utf8')]));
const capa = (f: string) => (f.includes('/') ? f.split('/')[0]! : '');
const importa = new Map(
  archivos.map(f => [f, [...texto.get(f)!.matchAll(/from '(\.[^']+)'/g)].map(m => relative(SRC, join(SRC, dirname(f), m[1]!)))] as const)
);

test('cada capa importa solo lo que le corresponde', () => {
  const mal = archivos.flatMap(f =>
    importa
      .get(f)!
      .filter(d => capa(f) && capa(d) !== capa(f) && !PERMITE[capa(f)]?.includes(capa(d)))
      .map(d => `${f} importa ${d}`)
  );
  assert.deepEqual(mal, []);
  assert.deepEqual(
    archivos.filter(f => !capa(f)),
    ['enlace.ts', 'main.ts', 'shim.ts'],
    'en la raíz solo van los puntos de entrada'
  );
});
test('no hay ciclos entre módulos', () => {
  const visto = new Map<string, boolean>();
  const ciclo = (f: string, via: string[]): string | undefined => {
    if (visto.get(f)) return;
    if (visto.has(f)) return [...via.slice(via.indexOf(f)), f].join(' → ');
    visto.set(f, false);
    for (const d of importa.get(f) || []) {
      const c = ciclo(d, [...via, f]);
      if (c) return c;
    }
    visto.set(f, true);
    return;
  };
  for (const f of archivos) assert.equal(ciclo(f, []), undefined);
});
test('ningún archivo apaga la revisión de tipos', () => {
  assert.deepEqual(
    archivos.filter(f => /@ts-(nocheck|ignore)/.test(texto.get(f)!)),
    []
  );
});
test('cada botón tiene su acción y cada acción su botón', () => {
  const html = readFileSync(join(SRC, '../index.html'), 'utf8') + [...texto.values()].join('\n');
  // Los botones se escriben a mano (data-a="x") o con piezas.ts: boton({ a: 'x' }), seguro({ a: 'x' }) o ib('x', …).
  const botones = new Set([...html.matchAll(/data-a="(\w+)"|\b(?:boton|seguro)\(\s*\{[^}]*?\ba: '(\w+)'|\bib\('(\w+)'/g)].map(m => (m[1] || m[2] || m[3])!));
  const s = texto.get('vista/acciones.ts')!,
    cuerpo = s.slice(s.indexOf('export const A = {'), s.indexOf('} satisfies'));
  const acciones = new Set([...cuerpo.matchAll(/^ {2}(\w+)[:,]/gm)].map(m => m[1]!));
  assert.deepEqual([...botones].sort(), [...acciones].sort());
});
