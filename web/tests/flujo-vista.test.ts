// Un workflow en pantalla: el plan y su OK en el chat, una sola tarjeta, los pasos en el detalle y las plantillas.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { abrir, AHORA, hasta, hayNavegador } from './pagina.ts';

const bloque = (k: string, x: object) => '\n```' + k + '\n' + JSON.stringify(x) + '\n```';
const plan = (respuesta: string, ...acciones: object[]) => JSON.stringify({ respuesta, acciones });
const PASOS = [
  { id: 'ver', titulo: 'Analizar el filtro', detalle: 'Encontrá dónde se filtran las fechas.', modelo: 'haiku', escribe: false },
  { id: 'casos', titulo: 'Juntar casos', detalle: 'Listá las fechas raras.', escribe: false },
  { id: 'fix', titulo: 'Corregir el filtro', detalle: 'Corregí el filtro y sumá tests.', escribe: true, depende: ['ver', 'casos'] },
  { id: 'rev', titulo: 'Revisar la corrección', detalle: 'Mirá el diff y corré los tests.', depende: ['fix'], verifica: 'fix' },
  { id: 'doc', titulo: 'Actualizar el README', detalle: 'Documentá el cambio.', escribe: true, depende: ['fix'] }
];
const crear = { tipo: 'crear_workflow', proyecto: 'demo', titulo: 'Arreglar las fechas', objetivo: 'El filtro pierde el último día del mes.', pasos: PASOS };
const vieja = { nombre: 'Agent-BBB', detalle: 'x', proyectoId: 'p1', rol: 'general', creada: AHORA - 9e6, act: AHORA - 8e6, ticket: '', usarWt: false };
const pasoViejo = (id: string, titulo: string, x: object) => ({ id, titulo, detalle: 'x', rol: 'general', modelo: 'sonnet', escribe: false, depende: [], estado: 'pendiente', rechazos: 0, ...x });
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false, tema: 'oscuro' },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [
    // Estaba activo al cerrar la app.
    { ...vieja, id: 'w1', titulo: 'Migrar el login', estado: 'esperando', flujo: { estado: 'activo', pasos: [pasoViejo('a', 'Relevar', { estado: 'listo', resultado: 'Hay 3 pantallas.', tareaId: 'w1a' }), pasoViejo('b', 'Proponer', { estado: 'curso', depende: ['a'], tareaId: 'w1b' })] } },
    { ...vieja, id: 'w1a', titulo: 'Relevar', estado: 'hecha', jefeId: 'w1', final: 'Hay 3 pantallas.' },
    { ...vieja, id: 'w1b', titulo: 'Proponer', estado: 'curso', sesion: 's9', jefeId: 'w1' },
    { ...vieja, id: 'sola', nombre: 'Agent-CCC', titulo: 'Subir versión', estado: 'interrumpida', sesion: 's2' }
  ],
  esc: [],
  uso: null
};

/** Contraste de cada texto, con los fondos traslúcidos compuestos sobre lo que tienen detrás. */
const contraste = (sel: string) => `(() => {
  const cx = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const pinta = c => { cx.fillStyle = c; cx.fillRect(0, 0, 1, 1); };
  const lum = () => { const [r, g, b] = [...cx.getImageData(0, 0, 1, 1).data].map(v => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  return [...document.querySelectorAll('${sel}')].map(e => {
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

test('de pedirlo en el chat a terminarlo, con su tarjeta, sus pasos y su plantilla', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 90000 }, async () => {
  const { page: p, errores, cerrar } = await abrir({
    estado,
    guion: {
      orquestador: [
        plan('Te dejo el plan para aprobar.', crear),
        plan('La guardo.', { tipo: 'guardar_plantilla', tarea: '$ID', nombre: 'Corregir con revisión' }),
        plan('Te la dejo para aprobar.', { tipo: 'usar_plantilla', plantilla: 'Corregir con revisión', proyecto: 'demo', titulo: 'Arreglar las horas', pedido: 'Las horas salen corridas.' })
      ],
      agentes: {
        'Analizar el filtro': [{ texto: 'Está en fechas.ts.', freno: 'ver' }],
        'Juntar casos': [{ texto: 'Fin de mes y bisiestos.', freno: 'casos' }],
        'Corregir el filtro': [{ texto: 'No encontré npm.', error: true }, 'Corregido.', 'Corregido, con bisiestos.'],
        'Revisar la corrección': ['Falta algo.' + bloque('veredicto', { aprueba: false, hallazgos: ['fechas.ts:12: falla en bisiestos'] }), 'Ahora sí.' + bloque('veredicto', { aprueba: true, hallazgos: [] })],
        'Actualizar el README': ['README al día.']
      }
    }
  });
  const foto = async (n: string) => {
    if (!process.env.FOTOS) return;
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(process.env.FOTOS, 'flujo-' + n + '.png'), animations: 'disabled' });
  };
  const decir = async (s: string) => {
    await p.fill('#chm', s);
    await p.press('#chm', 'Enter');
  };
  const carta = (t: string) => p.locator('#board .card', { hasText: t });
  const flujo = (c: string) => `(t=>t&&(${c}))(JSON.parse(__archivos['~/.gestos/state.json']).tareas.find(t=>t.titulo==='Arreglar las fechas'))`;
  const estados = (s: string) => hasta(p, flujo(`t.flujo.pasos.map(p=>p.estado[0]).join('')==='${s}'`));
  const fila = (t: string) => p.locator('#dwb .ps', { hasText: t });
  const botones = () => p.locator('#dwh .lp button').allInnerTexts();
  try {
    await hasta(p, `!!__archivos['~/.gestos/state.json']&&!!window.__alTocar`);
    // El que había quedado a medias no arranca solo, y "Reanudar todas" no lo toca. Sus pasos no tienen tarjeta.
    assert.match(await carta('Migrar').innerText(), /En pausa[\s\S]*🧩 1\/2 pasos · en pausa/);
    assert.equal(await p.locator('#board .card').count(), 2);
    assert.match(await p.innerText('#aviso'), /^Una tarea quedó interrumpida/);
    await p.click('#aviso [data-a=reanudarTodas]');
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas.find(t=>t.id==='sola').estado==='revisar'`);
    assert.match(await carta('Migrar').innerText(), /en pausa/);

    await decir('Arreglá las fechas por pasos');
    await p.waitForSelector('#chl .ec');
    const tarjeta = await p.innerText('#chl .ec');
    for (const r of [/ANTES DE ARRANCAR/i, /Arreglar las fechas/, /pierde el último día/, /Solo lee · general · haiku/]) assert.match(tarjeta, r);
    for (const s of PASOS) assert.ok(tarjeta.includes(s.titulo) && tarjeta.includes(s.detalle), s.titulo);
    assert.match(tarjeta, /Edita archivos[\s\S]*después de ver, casos[\s\S]*verifica fix/);
    assert.equal(await carta('Arreglar').count(), 0);
    await foto('ok');
    await decir('ok');
    await estados('ccppp');
    await p.waitForSelector('#board .card:has-text("Arreglar las fechas")');
    assert.equal(await p.locator('#board .card').count(), 3, 'una sola tarjeta para todo el workflow');
    assert.match(await carta('Arreglar').innerText(), /🧩 0\/5 pasos · Analizar el filtro, Juntar casos/);
    assert.equal(await p.locator('.col.trabajando .card', { hasText: 'Arreglar' }).count(), 1);
    await foto('tablero');

    await carta('Arreglar').click();
    await p.waitForSelector('#dwb .pasos');
    assert.deepEqual(await botones(), ['⏸ Pausar', '⏹ Cortar']);
    assert.equal(await p.locator('#dwb .ps').count(), 5);
    assert.match(await fila('3. Corregir').innerText(), /Pendiente[\s\S]*edita · después de Analizar el filtro, Juntar casos/i);
    assert.equal(await fila('3. Corregir').locator('button').count(), 0);
    await foto('corriendo');
    await p.evaluate(`__sueltos.add('ver');__sueltos.add('casos')`);

    // Falla, y se reintenta desde su fila.
    await hasta(p, flujo(`t.flujo.estado==='detenido'`));
    await p.waitForSelector('#dwh .lp:has-text("se detuvo en Corregir el filtro")');
    assert.deepEqual(await botones(), ['⏹ Cortar']);
    assert.match(await fila('1. Analizar').innerText(), /Listo[\s\S]*tokens generados[\s\S]*Desde acá/);
    assert.match(await fila('3. Corregir').innerText(), /No encontré npm[\s\S]*Reintentar[\s\S]*Desde acá/);
    await foto('fallo');
    for (const tema of ['light', 'dark']) {
      await p.evaluate(`document.documentElement.dataset.theme='${tema}'`);
      await foto('tema-' + tema);
      const c = (await p.evaluate(contraste('#dwh .lpt b,#dwh .lp p,#dwb .pst button,#dwb .pst b,#dwb .psx,#dwb .ps small,#dwb .ps .err'))) as number[];
      assert.ok(c.length > 15 && Math.min(...c) >= 4.5, `${tema}: ${c.map(x => x.toFixed(1))}`);
    }
    // Se abre con un clic, y vuelve.
    await fila('3. Corregir').locator('[data-a=abrir]').click();
    await p.waitForSelector('#dwh .lp:has-text("Paso 3 de 5")');
    await foto('paso');
    await p.click('#dwh .lp [data-a=abrir]');
    await p.waitForSelector('#dwb .pasos');
    await fila('3. Corregir').locator('[data-a=pasoReintentar]').click();
    // La verificación lo rechaza una vez, corrige y sigue hasta el final.
    await estados('lllll');
    await p.waitForSelector('#dwh .lp:has-text("5/5 pasos")');
    assert.deepEqual(await botones(), []);
    assert.equal(await p.locator('#dwb .ps .bt button').count(), 0);
    assert.match(await fila('4. Revisar').innerText(), /aprobó/);
    assert.match(await p.innerText('#dwb'), /Total: [\d.,k]+ tokens/);
    await foto('terminado');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.col.revisar .card', { hasText: 'Arreglar' }).count(), 1);

    // Desde una plantilla también se ve el plan entero antes del OK.
    await p.evaluate(`__guion.orquestador[0]=__guion.orquestador[0].replace('$ID',JSON.parse(__archivos['~/.gestos/state.json']).tareas.find(t=>t.titulo==='Arreglar las fechas').id)`);
    await decir('Guardalo como plantilla');
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).plantillas?.length===1`);
    await decir('Usala para las horas');
    await p.waitForSelector('#chl .ec:has-text("Arreglar las horas")');
    const otra = p.locator('#chl .ec', { hasText: 'Arreglar las horas' });
    assert.match(await otra.innerText(), /horas salen corridas[\s\S]*Analizar el filtro[\s\S]*Actualizar el README/);
    await otra.locator('button', { hasText: 'Rechazar' }).click();
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).okOrq.at(-1).estado==='rechazada'`);
    assert.equal(await carta('Arreglar las horas').count(), 0);

    // El que quedó en pausa: rehacer y cortar piden un segundo clic.
    await carta('Migrar').click();
    await p.waitForSelector('#dwb .pasos');
    assert.deepEqual(await botones(), ['▶ Reanudar', '⏹ Cortar']);
    await fila('1. Relevar').locator('[data-a=pasoDesde]').click();
    await p.waitForSelector('#dwb [data-a=pasoDesde]:has-text("¿Rehacer")');
    await p.click('#dwh [data-a=flujoCortar]');
    await p.waitForSelector('#dwh [data-a=flujoCortar]:has-text("¿Seguro?")');
    await p.click('#dwh [data-a=flujoCortar]');
    await p.waitForSelector('#dwh .lp:has-text("Lo cortaste")');
    assert.deepEqual(await botones(), []);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
