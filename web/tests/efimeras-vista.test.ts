// La tarjeta de una Ephemeral task, su detalle y los botones, en la página compilada.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { abrir, AHORA, hasta, hayNavegador } from './pagina.ts';

const RESULTADO =
  '## El timeout sale de `config.yml`\n\nLo lee `src/http.ts` y lo pisa la variable **HTTP_TIMEOUT**.\n\n| Dónde | Valor |\n|---|---|\n| config.yml | 30 s |\n| producción | 10 s |\n\n1. Subir el valor en producción\n2. Borrar la variable\n\n```\nHTTP_TIMEOUT=30\n```';
const tarea = (id: string, titulo: string, estado: string) => ({
  id: id + '-0000-4000-8000-000000000001',
  nombre: 'Agent-' + id.slice(0, 3).toUpperCase(),
  titulo,
  detalle: '',
  proyectoId: 'p1',
  rol: 'general',
  estado,
  sesion: 's' + id,
  creada: AHORA - 9e6,
  act: AHORA - 8e6
});
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false, tema: 'oscuro' },
  proyectos: [
    { id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' },
    { id: 'p2', nombre: 'otro', path: 'C:\\proyectos\\otro' }
  ],
  tareas: [tarea('aaa11111', 'Migrar el login', 'revisar'), tarea('bbb11111', 'Ordenar estilos', 'nueva'), tarea('ccc11111', 'Actualizar dependencias', 'hecha')],
  esc: [],
  uso: null,
  efiRec: [{ id: 'efi-aaaaaaaa', proyectoId: 'p2', pedido: 'Formato anterior', resultado: 'Dato **viejo**', t: AHORA - 9e6 }]
};
const efi = (pedido: string) => ({ tipo: 'ephemeral', proyecto: 'p1', pedido });

test('tarjeta con rayo en tres columnas, resultado en el detalle y finalizar la borra', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
  const { page: p, errores, cerrar } = await abrir({
    estado,
    guion: {
      orquestador: [
        JSON.stringify({
          respuesta: 'Lo averiguo. Te dejo el resultado en las tarjetas.',
          acciones: [efi('¿De dónde sale el timeout de las llamadas HTTP?'), efi('Revisá por qué falló el último pipeline'), efi('Compará las dos librerías de fechas que usa el repo')]
        })
      ],
      ephemeral: [RESULTADO, { texto: 'No hay conexión con el servidor', error: true }, { cuelga: true, texto: '', usa: [{ name: 'Grep', input: { pattern: 'dayjs|date-fns' } }] }]
    }
  });
  const foto = async (n: string) => {
    if (!process.env.FOTOS) return;
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(process.env.FOTOS, n + '.png'), animations: 'disabled' });
  };
  const enCol = (c: string) => p.locator(`.col.${c} .card:has(.rayo) .ct`).allInnerTexts();
  const carta = (t: string) => p.locator('#board .card', { hasText: t });
  const guardadas = `JSON.parse(__archivos['~/.gestos/state.json']).efimeras`;
  const tema = async (t: string) => {
    await p.click('[data-a=ajustes]');
    await p.click('[data-a=ajTab][data-id=gen]').catch(() => {});
    await p.click(`[data-a=tema][data-id=${t}]`);
    await p.click('[data-a=cerrarDlg]');
  };
  try {
    await hasta(p, `!!__archivos['~/.gestos/state.json']&&!!window.__alTocar`);
    assert.deepEqual(await enCol('revisar'), ['Formato anterior']);
    await p.fill('#chm', 'Averiguá tres cosas');
    await p.press('#chm', 'Enter');
    await hasta(p, `${guardadas}?.map(e=>e.estado).join()==='revisar,revisar,interrumpida,curso'`);
    await p.waitForSelector('.col.trabajando .cl');
    assert.deepEqual(await enCol('revisar'), ['¿De dónde sale el timeout de las llamadas HTTP?', 'Formato anterior']);
    assert.deepEqual(await enCol('porhacer'), ['Revisá por qué falló el último pipeline']);
    assert.deepEqual(await enCol('trabajando'), ['Compará las dos librerías de fechas que usa el repo']);
    assert.deepEqual(await enCol('hecha'), []);
    assert.equal(await p.locator('#board .card:has(.rayo)').count(), 4);
    assert.match(await carta('pipeline').innerText(), /No hay conexión con el servidor/);
    assert.equal(await p.innerText('#chs'), '', 'no cuenta como agente trabajando');
    assert.equal(await p.locator('#aviso').isVisible(), false, 'no figura como tarea interrumpida');

    const rayo = carta('timeout').locator('.rayo');
    assert.equal(await rayo.getAttribute('aria-label'), 'Ephemeral task');
    const [r, c] = [(await rayo.boundingBox())!, (await carta('timeout').boundingBox())!];
    assert.ok(c.x + c.width - (r.x + r.width) < 20 && r.y - c.y < 20, 'arriba a la derecha');
    await rayo.hover();
    await p.waitForSelector('#tip.on');
    assert.equal(await p.innerText('#tip'), 'Ephemeral task');
    await foto('oscuro-tablero');
    await tema('claro');
    await rayo.hover();
    await p.waitForSelector('#tip.on');
    await foto('claro-tablero');

    const chat = await p.innerText('#chl');
    assert.match(chat, /⚡ Ephemeral task lista: ¿De dónde sale/);
    assert.ok(!chat.includes('HTTP_TIMEOUT'), 'el resultado no va al chat');
    await p.locator('#chl .om', { hasText: 'lista: ¿De dónde' }).getByText('Ver tarjeta').click();
    await p.waitForSelector('#dwt .md table');
    assert.equal(await p.locator('#dwt .md table td').count(), 4);
    assert.equal(await p.locator('#dwt .md h4, #dwt .md h3, #dwt .md h2').count(), 1);
    assert.equal(await p.locator('#dwf').isVisible(), false);
    assert.deepEqual(await p.locator('#dwh .st').allInnerTexts(), ['Por hacer', 'Trabajando', 'Para revisar']);
    await foto('claro-resultado');
    await p.keyboard.press('Escape');
    await tema('oscuro');
    await carta('timeout').click();
    await p.waitForSelector('#dwt .md table');
    await foto('oscuro-resultado');
    await p.click('#dwh [data-a=efiFinalizar]');
    await p.waitForSelector('#dw', { state: 'hidden' });
    assert.equal(await carta('timeout').count(), 0);
    await hasta(p, `!${guardadas}.some(e=>e.pedido.includes('timeout'))`);
    assert.equal(await p.locator('#chl .om', { hasText: 'lista: ¿De dónde' }).getByText('Ver tarjeta').count(), 0);

    await carta('pipeline').click();
    await p.waitForSelector('#dwh [data-a=efiReintentar]');
    assert.match(await p.innerText('#dwv'), /No hay conexión/);
    await foto('oscuro-fallo');
    await p.click('#dwh [data-a=efiReintentar]');
    await hasta(p, `${guardadas}.find(e=>e.pedido.includes('pipeline')).estado==='revisar'`);
    await p.waitForSelector('#dwh [data-a=efiFinalizar]');
    await p.keyboard.press('Escape');

    await carta('librerías').click();
    await p.waitForSelector('#dwh [data-a=efiDetener]');
    assert.match(await p.innerText('#dwt'), /dayjs\|date-fns/);
    await p.click('#dwh [data-a=efiDetener]');
    await p.waitForSelector('#dwh [data-a=efiReintentar]');
    await p.click('#dwh [data-a=quitar]');
    await p.getByText('¿Seguro?').click();
    await hasta(p, `${guardadas}.length===2`);
    await carta('Migrar el login').click();
    // El detalle de una tarea sigue con su campo para escribirle.
    await p.waitForSelector('#dwf', { state: 'visible' });
    await p.keyboard.press('Escape');

    await p.evaluate(`__alTocar('efi-aaaaaaaa')`);
    await p.waitForSelector('#dwh .rayo');
    assert.match(await p.innerText('#dwt'), /Dato viejo/);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
