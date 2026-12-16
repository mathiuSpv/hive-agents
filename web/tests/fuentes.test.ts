// Las fuentes van en el programa: la página se ve igual que con Google Fonts y no se conecta a ningún lado.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { abrir, hayNavegador } from './pagina.ts';

const WEB = join(import.meta.dirname, '..');
const leer = (f: string) => readFileSync(join(WEB, f), 'utf8');

test('ni la página ni los estilos cargan nada de afuera', () => {
  for (const f of ['index.html', ...globSync('css/*.css', { cwd: WEB })]) assert.doesNotMatch(leer(f), /(?:src|href)="(?:https?:)?\/\/|url\(\s*['"]?(?:https?:)?\/\/|@import\s+(?:url\()?['"]?(?:https?:)?\/\//i, f);
});
test('cada fuente declarada está, con su licencia, y no sobra ninguna', () => {
  const usadas = [...leer('css/fuentes.css').matchAll(/url\((fuentes\/[\w-]+\.woff2)\)/g)].map(m => 'css/' + m[1]);
  assert.deepEqual([...new Set(usadas)].sort(), globSync('css/fuentes/*.woff2', { cwd: WEB }).sort());
  for (const f of ['inter', 'inter-tight']) assert.match(leer(`css/fuentes/OFL-${f}.txt`), /SIL OPEN FONT LICENSE Version 1\.1/);
});
test('la página carga los pesos que usa desde la app, sin conexiones externas', { skip: !hayNavegador && 'falta el navegador de prueba' }, async () => {
  const { page, errores, cerrar } = await abrir({ estado: { version: 1, config: {}, proyectos: [], tareas: [], esc: [], uso: null } });
  try {
    await page.waitForSelector('#board *');
    // Las cinco a propósito: cuáles pide la página sola depende de lo que haya en pantalla.
    const r = await page.evaluate(async () => {
      const F = ['400 15px Inter', '500 15px Inter', '600 15px Inter', "600 15px 'Inter Tight'", "700 15px 'Inter Tight'"];
      return Promise.all(F.map(async f => (await document.fonts.load(f, 'Año')).map(x => `${x.family} ${x.weight} ${x.status}`.replaceAll('"', ''))));
    });
    assert.deepEqual(r, [['Inter 400 loaded'], ['Inter 500 loaded'], ['Inter 600 loaded'], ['Inter Tight 600 loaded'], ['Inter Tight 700 loaded']]);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
