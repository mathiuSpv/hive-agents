// Un mensaje a una tarea sin arrancar, en la página compilada: se ve en el detalle y sigue ahí al volver a abrir la app.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright-core';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const ID = '4e6a0b9e-9b52-4925-bccd-f7e710ac08c5';
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [{ id: ID, titulo: 'Alfa', detalle: 'Pedido original', proyectoId: 'p1', rol: 'general', estado: 'nueva', creada: 1, act: 1 }],
  esc: [],
  uso: null
};
const pedir = async (p: Page, s: string) => {
  await p.fill('#chm', s);
  await p.press('#chm', 'Enter');
};
const respuesta = (...acciones: object[]) => JSON.stringify({ respuesta: 'Va', acciones });
const guardado = (p: Page) => p.evaluate(`JSON.parse(__archivos['~/.gestos/state.json'])`) as Promise<typeof estado>;
const verPedido = async (p: Page) => {
  await p.click('#board .card:has(.ct:text-is("Alfa"))');
  await p.click('#dwh [data-a=resumen]');
  await p.click('#dws [data-a=tabR][data-id=det]');
  return p.innerText('#dws .rcont .pan');
};

test('el mensaje se ve en el detalle, sobrevive a reabrir la app y le llega al agente', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
  const a = await abrir({
    estado,
    guion: { orquestador: [respuesta({ tipo: 'mensaje', tarea: ID, texto: 'Primero esto' }, { tipo: 'mensaje', tarea: ID, texto: 'Después aquello' })] }
  });
  let quedo: typeof estado & { orq?: string };
  try {
    await a.page.waitForSelector('#board .card');
    await pedir(a.page, 'Avisale');
    await hasta(a.page, `JSON.parse(__archivos['~/.gestos/state.json']).orqHist?.some(m=>m.resultados)`);
    assert.match(await verPedido(a.page), /Pedido original[\s\S]*Primero esto[\s\S]*Después aquello/);
    quedo = await guardado(a.page);
    assert.equal(quedo.tareas[0]!.estado, 'nueva');
    assert.deepEqual(a.errores, []);
  } finally {
    await a.cerrar();
  }
  const b = await abrir({ estado: quedo, guion: { sesOrq: quedo.orq, orquestador: [respuesta({ tipo: 'iniciar', tarea: ID })], agentes: { Alfa: ['Listo.'] } } });
  try {
    await b.page.waitForSelector('#board .card');
    assert.match(await verPedido(b.page), /Pedido original[\s\S]*Primero esto[\s\S]*Después aquello/);
    await b.page.keyboard.press('Escape');
    await b.page.keyboard.press('Escape');
    await pedir(b.page, 'Arrancala');
    await hasta(b.page, `JSON.parse(__archivos['~/.gestos/state.json']).tareas[0].estado==='revisar'`);
    const entradas = (await b.page.evaluate(`__registro.filter(r=>r[0]==='spawn').map(r=>r[4])`)) as string[];
    assert.ok(entradas.some(e => /^Tarea: Alfa[\s\S]*Pedido original[\s\S]*Primero esto[\s\S]*Después aquello/.test(e)));
    assert.deepEqual(b.errores, []);
  } finally {
    await b.cerrar();
  }
});
test('lo que espera para el próximo turno de una tarea ya arrancada se ve en el detalle', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
  const t = { ...estado.tareas[0]!, estado: 'interrumpida', sesion: 's', mensaje: 'Falta **esto**' };
  const { page, errores, cerrar } = await abrir({ estado: { ...estado, tareas: [t] } });
  try {
    await page.waitForSelector('#board .card');
    await verPedido(page);
    assert.match(await page.innerText('#dws .rcont'), /Mensaje pendiente\s+Falta esto/i);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
