// Un loop en pantalla: el OK en el chat, la línea de la tarjeta, la franja y la solapa del detalle, y los permisos para todas las vueltas.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { abrir, AHORA, hasta, hayNavegador } from './pagina.ts';

const bloque = (x: object) => '```vuelta\n' + JSON.stringify({ cumplido: false, avance: true, evidencia: 'npm test: 3 fallas de 85', notas: 'Queda `fechas.test.ts`: falla por la zona horaria.', ...x }) + '\n```';
const crear = (titulo: string, loop: object) => ({ tipo: 'crear_tarea', proyecto: 'demo', titulo, detalle: 'Corré npm test y corregí lo que falle.', rol: 'general', modelo: 'haiku', loop });
const plan = (respuesta: string, ...acciones: object[]) => JSON.stringify({ respuesta, acciones });
const vieja = {
  id: 'aaa11111-0000-4000-8000-000000000001',
  nombre: 'Agent-AAA',
  titulo: 'Migrar el login',
  detalle: 'x',
  proyectoId: 'p1',
  rol: 'general',
  estado: 'interrumpida',
  sesion: 's1',
  creada: AHORA - 9e6,
  act: AHORA - 8e6
};
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false, tema: 'oscuro' },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [
    vieja,
    // Estaba activo al cerrar la app.
    {
      ...vieja,
      id: 'bbb11111-0000-4000-8000-000000000001',
      nombre: 'Agent-BBB',
      titulo: 'Vigilar el deploy',
      estado: 'encola',
      loop: { hasta: 'el sitio responde la versión nueva', ritmo: 'intervalo', cadaMin: 30, max: 20, estado: 'activo', vuelta: 1, sinAvance: 0, fallas: 0, proxima: AHORA - 1, hist: [{ n: 1, t: AHORA - 4e6, durMs: 5000, tokIn: 900, tokOut: 40, avance: false, evidencia: 'sigue la 1.2' }] }
    }
  ],
  esc: [],
  uso: null
};

/** Contraste de cada texto de la franja, con los fondos traslúcidos compuestos sobre lo que tienen detrás. */
const contraste = `(() => {
  const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pinta = c => { cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); };
  const lum = () => { const [r, g, b] = [...cx.getImageData(0, 0, 1, 1).data].map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return [...document.querySelectorAll('#dwh .lpt b,#dwh .lpt span,#dwh .lp p,#dwh .lp p span,#dwh .lp .mot')].map(e => {
    const F = [];
    for (let x = e; x; x = x.parentElement) F.unshift(getComputedStyle(x).backgroundColor);
    pinta(getComputedStyle(document.documentElement).colorScheme.includes('light') ? '#fff' : '#000');
    F.forEach(pinta);
    const f = lum();
    pinta(getComputedStyle(e).color);
    const t = lum();
    return (Math.max(f, t) + 0.05) / (Math.min(f, t) + 0.05);
  });
})()`;

test('de pedirlo en el chat a terminarlo, con su tarjeta, su detalle y sus permisos', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 90000 }, async () => {
  const { page: p, errores, cerrar } = await abrir({
    estado,
    guion: {
      orquestador: [plan('Te dejo el loop para aprobar.', crear('Corregir los tests', { hasta: '`npm test` termina sin fallas', ritmo: 'intervalo', cada_min: 10, max_vueltas: 5 }))],
      agentes: {
        'Corregir los tests': [
          { texto: 'Necesito permiso.', usa: [{ name: 'Bash', input: { command: 'npm run preparar' }, niega: true }, { name: 'Bash', input: { command: 'git push' }, niega: true }] },
          'Arreglé 4.\n' + bloque({}),
          { texto: 'Arreglé 2 más.\n' + bloque({ evidencia: 'npm test: 1 falla de 85' }), freno: 'dos' },
          bloque({ cumplido: true, evidencia: 'npm test: 85 de 85' })
        ]
      }
    }
  });
  const foto = async (n: string) => {
    if (!process.env.FOTOS) return;
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(process.env.FOTOS, 'loop-' + n + '.png'), animations: 'disabled' });
  };
  const decir = async (s: string) => {
    await p.fill('#chm', s);
    await p.press('#chm', 'Enter');
  };
  const carta = (t: string) => p.locator('#board .card', { hasText: t });
  const loop = (c: string) => `(t=>${c})(JSON.parse(__archivos['~/.gestos/state.json']).tareas.find(t=>t.titulo==='Corregir los tests'))`;
  const botones = () => p.locator('#dwh .lp button').allInnerTexts();
  try {
    await hasta(p, `!!__archivos['~/.gestos/state.json']&&!!window.__alTocar`);
    // El que había quedado a medias no arranca solo, y "Reanudar todas" no lo toca.
    assert.match(await carta('Vigilar').innerText(), /En pausa[\s\S]*🔁 1\/20 · en pausa/);
    assert.match(await p.innerText('#aviso'), /^Una tarea quedó interrumpida/);
    await p.click('#aviso [data-a=reanudarTodas]');
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas[0].estado==='revisar'`);
    assert.match(await carta('Vigilar').innerText(), /en pausa/);

    await decir('Corregí los tests hasta que pasen');
    await p.waitForSelector('#chl .ec');
    const tarjeta = await p.innerText('#chl .ec');
    for (const r of [/ANTES DE ARRANCAR/i, /Corregir los tests/, /Condición: `npm test` termina sin fallas/, /cada 10 min/, /Máximo: 5 vueltas/, /Modelo: haiku/, /Corré npm test/]) assert.match(tarjeta, r);
    assert.equal(await carta('Corregir').count(), 0);
    await foto('ok');
    await decir('ok');
    await p.waitForSelector('#board .card:has-text("Corregir")');

    // Pide permiso por lo que se puede aprobar; el push bloqueado no se pregunta.
    await hasta(p, loop(`t?.estado==='esperando'`));
    await p.click('#notb');
    const permiso = p.locator('#notl .ec');
    assert.match(await permiso.innerText(), /npm run preparar[\s\S]*Para todas las vueltas/);
    assert.doesNotMatch(await permiso.innerText(), /git push/);
    await foto('permiso');
    await permiso.getByText('Para todas las vueltas').click();
    await hasta(p, loop(`t.loop.hist.length===1`));
    await p.keyboard.press('Escape');
    assert.match(await carta('Corregir').innerText(), /Entre vueltas[\s\S]*🔁 1\/5 · próxima 22:10/);
    assert.equal(await p.locator('.col.trabajando .card', { hasText: 'Corregir' }).count(), 1);
    assert.equal(await carta('Corregir').locator('.cv').evaluate(e => e.scrollWidth > e.clientWidth), false, 'la próxima vuelta se lee entera');
    await foto('tablero');

    await carta('Corregir').click();
    await p.waitForSelector('#dwh .lp');
    assert.match(await p.innerText('#dwh .lp'), /🔁 1\/5 · próxima 22:10[\s\S]*cada 10 min[\s\S]*Hasta que:[\s\S]*npm test/);
    assert.deepEqual(await botones(), ['⏩ Ahora', '⏸ Pausar', '⏹ Cortar']);
    assert.match((await p.getAttribute('#dwf textarea', 'placeholder'))!, /próxima vuelta/);
    await p.click('#dwh [data-a=loopPausar]');
    await p.waitForSelector('#dwh [data-a=loopReanudar]');
    assert.deepEqual(await botones(), ['▶ Reanudar', '⏹ Cortar']);
    assert.match(await p.innerText('#dwh .lp'), /en pausa[\s\S]*Lo pausaste/);
    await p.click('#dwh [data-a=loopReanudar]');
    await hasta(p, loop(`t.estado==='curso'&&t.loop.vuelta===2`));
    await p.waitForSelector('#dwh .lp:has-text("2/5")');
    assert.deepEqual(await botones(), ['⏸ Pausar', '⏹ Cortar']);
    await p.evaluate(`__sueltos.add('dos')`);
    await hasta(p, loop(`t.loop.hist.length===2`));

    await p.click('#dwh [data-a=resumen]');
    await p.click('[data-a=tabR][data-id=loop]');
    const panel = await p.innerText('#dws .rcont');
    for (const r of [/Condición[\s\S]*npm test/, /Bash\(npm run preparar\)/, /Quitar/, /zona horaria/, /1 falla de 85[\s\S]*3 fallas de 85[\s\S]*Total/]) assert.match(panel, r);
    await foto('detalle');
    await p.click('[data-a=loopQuitarPermiso]');
    await hasta(p, loop(`t.loop.permisos.length===0`));
    assert.doesNotMatch(await p.innerText('#dws .rcont'), /npm run preparar/);

    await p.click('#dwh [data-a=loopAhora]');
    await hasta(p, loop(`t.estado==='revisar'`));
    await p.waitForSelector('#dwh .lp:has-text("3/5")');
    assert.deepEqual(await botones(), []);
    await foto('terminado');
    // Se lee en los dos temas: contraste del texto de la franja contra su fondo.
    for (const tema of ['light', 'dark']) {
      await p.evaluate(`document.documentElement.dataset.theme='${tema}'`);
      await foto('tema-' + tema);
      const c = (await p.evaluate(contraste)) as number[];
      assert.ok(Math.min(...c) >= 4.5, `${tema}: ${c.map(x => x.toFixed(1))}`);
    }
    await p.click('#dwh [data-a=resumen]');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.col.revisar .card', { hasText: 'Corregir' }).count(), 1);
    assert.match(await carta('Corregir').innerText(), /🔁 3\/5/);

    // Cortar pide un segundo clic.
    await carta('Vigilar').click();
    await p.click('#dwh [data-a=loopCortar]');
    await p.waitForSelector('#dwh [data-a=loopCortar]:has-text("¿Seguro?")');
    await p.click('#dwh [data-a=loopCortar]');
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas.find(t=>t.titulo==='Vigilar el deploy').estado==='revisar'`);
    await p.waitForSelector('#dwh .lp:has-text("Lo cortaste")');
    assert.deepEqual(await botones(), []);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
