// La pregunta al cerrar una tarea y el clic en su notificación, en la página compilada.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright-core';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const ID = '4e6a0b9e-9b52-4925-bccd-f7e710ac08c5';
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [
    { id: ID, titulo: 'Alfa', detalle: '', proyectoId: 'p1', rol: 'general', estado: 'revisar', sesion: 's', creada: 1, act: 1 },
    { id: 'bbbbbbbb-1', titulo: 'Beta', detalle: '', proyectoId: 'p1', rol: 'general', estado: 'revisar', sesion: 's2', creada: 1, act: 1 }
  ],
  esc: [],
  uso: null
};
const estadoDe = (p: Page) => p.evaluate(`JSON.parse(__archivos['~/.gestos/state.json']).tareas[0].estado`);
const avisos = (p: Page) => p.evaluate(`__registro.filter(r=>r[0]==='notify').map(r=>r[1])`) as Promise<{ body: string; tareaId: string }[]>;
const cerrarDesdeTarjeta = async (p: Page) => {
  await p.click('#board .card:has(.ct:text-is("Alfa"))');
  await p.click('#dwh [data-a=hecha]');
  await p.waitForSelector('#dlg[open]');
};
const caso = (nombre: string, guion: object, f: (p: Page) => Promise<void>) =>
  test(nombre, { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
    const { page, errores, cerrar } = await abrir({ estado, guion });
    try {
      await hasta(page, `!!__archivos['~/.gestos/state.json']&&!!window.__alTocar`);
      await page.waitForSelector('#board .card');
      await f(page);
      assert.deepEqual(errores, []);
    } finally {
      await cerrar();
    }
  });

caso('cerrar desde la tarjeta con cambios: notifica, pregunta y respeta la decisión', { git: ' M a.txt' }, async p => {
  await cerrarDesdeTarjeta(p);
  assert.match(await p.innerText('#dlgf'), /Falta cerrar el trabajo[\s\S]*1 archivo sin commitear/);
  assert.equal(await estadoDe(p), 'revisar');
  const L = await avisos(p);
  assert.equal(L.length, 1);
  assert.equal(L[0]!.tareaId, ID);
  assert.match(L[0]!.body, /^Alfa\. Falta commitear/);
  await p.click('#dlg [data-a=hechaIgual]');
  await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas[0].estado==='hecha'`);
});
caso('cerrar sin git: explica qué pasó y Reintentar vuelve a revisar', { sinGit: true }, async p => {
  await cerrarDesdeTarjeta(p);
  assert.match(await p.innerText('#dlgf'), /No pude revisar git[\s\S]*no está instalado en Windows/);
  assert.equal(await estadoDe(p), 'revisar');
  assert.match((await avisos(p))[0]!.body, /No pude revisar git/);
  await p.evaluate('__guion.sinGit=false');
  await p.click('#dlg .pri');
  await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas[0].estado==='hecha'`);
});
caso('el clic en la notificación abre esa tarea; una que ya no está no hace nada', {}, async p => {
  await p.evaluate(`__alTocar('bbbbbbbb')`);
  await hasta(p, `document.querySelector('#dwh')?.innerText.includes('Beta')`);
  await p.evaluate(`__alTocar('00000000')`);
  assert.match(await p.innerText('#dwh'), /Beta/);
});
