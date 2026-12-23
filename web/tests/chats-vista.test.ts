// El chat de una tarea y el del Orquestador, en la página compilada: los mismos globos, la misma caja de texto, y lo propio
// de la tarea (pedidos sin enviar, agente trabajando, avisos de Loop y Workflow, permisos y consultas) dibujado con ellos.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright-core';
import { estado, estadoChats, ids, idsChat, registros, registrosChats } from './datos.ts';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const sinNav = { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 };
const guion = { agentes: { 'Trabajando ahora': [{ texto: 'Listo, ya está.', freno: 'suelta' }] } };
const S = (c: string) => `(S=>${c})(JSON.parse(__archivos['~/.gestos/state.json']))`;
const abrirTarea = async (p: Page, id: string) => {
  await p.click(`#board .card[data-id="${id}"]`);
  await p.waitForSelector('#dw:not([hidden]) #dwt');
};
/** Lo que define cómo se ve un elemento. */
const estilo = (p: Page, sel: string, props: string[]) =>
  p.evaluate(
    ([s, P]) => {
      const e = document.querySelector(s as string);
      if (!e) return null;
      const c = getComputedStyle(e);
      return Object.fromEntries((P as string[]).map(k => [k, c.getPropertyValue(k)]));
    },
    [sel, props] as const
  );

for (const tema of ['claro', 'oscuro'])
  test(`los dos chats dibujan los globos y la caja con las mismas piezas (${tema})`, sinNav, async () => {
    const { page: p, errores, cerrar } = await abrir({ estado: estadoChats(tema), archivos: registrosChats, guion });
    try {
      await p.waitForSelector('#chl .om.vos');
      await abrirTarea(p, idsChat.charla);
      const globo = ['background-color', 'background-image', 'color', 'border-radius', 'font-size', 'font-family', 'padding-left', 'max-width'];
      assert.deepEqual(await estilo(p, '#dwt .om.vos:not(.auto)', globo), await estilo(p, '#chl .om.vos', globo), 'globo de la persona');
      assert.deepEqual(await estilo(p, '#dwt .om.otro', globo), await estilo(p, '#chl .om.otro', globo), 'globo del que contesta');
      assert.deepEqual(await estilo(p, '#dwt .om.otro > b', ['color', 'font-size', 'font-family']), await estilo(p, '#chl .om.otro > b', ['color', 'font-size', 'font-family']), 'cabecera');
      assert.deepEqual(await estilo(p, '#dwt .om.otro .md pre', ['background-color', 'font-family']), await estilo(p, '#chl .om.otro .md pre', ['background-color', 'font-family']), 'bloque de código');
      const caja = ['font-size', 'font-family', 'resize', 'padding-top'];
      assert.deepEqual(await estilo(p, '#msg', caja), await estilo(p, '#chm', caja), 'caja de texto');
      assert.deepEqual(await estilo(p, '#dwf', ['display', 'grid-template-columns']).then(x => x?.display), 'grid');

      // Cabecera con nombre y hora como la del Orquestador; la persona sin nombre, salvo en el pedido inicial.
      const t = await p.innerText('#dwt');
      assert.match(t, /Turno 1[\s\S]*VOS · pedido inicial[\s\S]*AGENT-D1A · \d\d:\d\d[\s\S]*Leyó[\s\S]*no es un repo de git[\s\S]*Turno 2[\s\S]*Dale, corregilo/);
      // El mensaje de otro agente lleva su nombre arriba y no lo repite en el texto.
      const otro = p.locator('#dwt .om.vos', { hasText: 'falta el caso bisiesto' });
      assert.match(await otro.innerText(), /^AGENT-B3C\s+ya revisé el cambio/);
      assert.equal(await p.locator('#dwt .om.vos.auto', { hasText: 'El comité de aprobación' }).count(), 1);
      // Los avisos de HiveAgents van centrados, como un globo de sistema.
      assert.equal(await p.locator('#dwt .om.sis', { hasText: 'Fin del turno' }).count(), 4);
      assert.deepEqual(errores, []);
    } finally {
      await cerrar();
    }
  });

test('lo que todavía no le llegó, el agente trabajando y los avisos de Loop y Workflow', sinNav, async () => {
  const { page: p, errores, cerrar } = await abrir({ estado: estadoChats('oscuro'), archivos: registrosChats, guion });
  try {
    await hasta(p, S(`S.tareas.some(t=>t.estado==='curso')`));
    // Trabajando: el mismo globo que "Pensando" del Orquestador.
    await abrirTarea(p, idsChat.curso);
    await p.waitForSelector('#dwt .om.otro.vivo .bd.run');
    assert.equal(await p.innerText('#dwt .om.vivo .bd.run'), 'Trabajando');
    await p.evaluate(`__sueltos.add('suelta')`);
    await hasta(p, `!document.querySelector('#dwt .om.vivo')&&document.querySelector('#dwt').innerText.includes('Listo, ya está.')`);
    await p.keyboard.press('Escape');

    // Sin arrancar: el pedido, con lo agregado, espera en cola como los mensajes encolados del chat general.
    await abrirTarea(p, idsChat.nueva);
    const cola = p.locator('#dwt .om.vos.cola');
    assert.match(await cola.innerText(), /VOS · pedido inicial[\s\S]*Revisá el filtro de fechas[\s\S]*Y mirá también el de horas[\s\S]*⏳ lo recibe al arrancar/);
    await p.keyboard.press('Escape');

    // Loop: cada vuelta avisa en orden, entre los mensajes; con otro filtro no se ven.
    await abrirTarea(p, idsChat.loop);
    const loop = await p.innerText('#dwt .tml');
    assert.match(loop, /Turno 1[\s\S]*🔁 Vuelta 1 de 20: con avance[\s\S]*Turno 2[\s\S]*🔁 Vuelta 2 de 20: sin avance/);
    assert.equal(await p.locator('#dwt .om.sis', { hasText: '🔁' }).count(), 2);
    await p.click('[data-a=filtro][data-id=cmd]');
    await hasta(p, `![...document.querySelectorAll('#dwt .om.sis')].some(e=>e.innerText.includes('🔁'))`);
    await p.click('[data-a=filtro][data-id=todo]');
    await p.keyboard.press('Escape');

    // Workflow sin sesión propia: sus pasos y, abajo, sus avisos.
    await abrirTarea(p, idsChat.flujo);
    assert.match(await p.innerText('#dwt'), /Pasos[\s\S]*Relevar[\s\S]*🧩 Paso 1 de 2: terminó "Relevar"/);
    // El paso se abre desde ahí y tiene su conversación.
    await p.click(`#dwt [data-a=abrir][data-id="${idsChat.paso}"]`);
    await hasta(p, `document.querySelector('#dwt').innerText.includes('Hay 3 pantallas.')`);
    assert.equal(await p.locator('#dwt .om.otro').count(), 1);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});

test('los permisos y las consultas se contestan desde el chat de la tarea, y 🔔 sigue igual', sinNav, async () => {
  const { page: p, errores, cerrar } = await abrir({ estado: estado(), archivos: registros });
  try {
    await p.waitForSelector('#board .card');
    // En 🔔 siguen los campos para el motivo y la respuesta.
    await p.click('#notb');
    await p.waitForSelector('#notl .ec input');
    assert.equal(await p.locator('#notl .ec input[id^="m-"]').count(), 1);
    assert.equal(await p.locator('#notl .ec textarea[id^="r-"]').count(), 1);
    await p.keyboard.press('Escape');

    // Permiso: la tarjeta va en un globo del agente, sin campos, y el botón lo aprueba.
    await abrirTarea(p, ids.permiso);
    const per = p.locator('#dwt .om.otro .ec');
    assert.match(await p.innerText('#dwt .om.otro.pide'), /AGENT-F7A · \d\d:\d\d [ap]\. m\. · pide permiso[\s\S]*Bash: git push/);
    assert.equal(await per.locator('input,textarea').count(), 0);
    await per.locator('[data-a=aprobar]').click();
    await hasta(p, S(`S.esc.find(x=>x.id==='x2bbbbbb').estado!=='abierta'`));
    await hasta(p, `!document.querySelector('#dwt .ec')`);
    await p.keyboard.press('Escape');

    // Consulta: la opción completa la caja del chat y Enter la responde.
    await abrirTarea(p, ids.esperando);
    assert.match(await p.innerText('#dwt .om.otro.pide'), /pregunta[\s\S]*¿A o B\?[\s\S]*Respondé abajo/);
    await p.locator('#dwt .ec [data-a=opcion]', { hasText: 'B' }).click();
    assert.equal(await p.inputValue('#msg'), 'B');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'msg');
    await p.press('#msg', 'Enter');
    await hasta(p, S(`(x=>x.estado!=='abierta'&&x.respuesta==='B')(S.esc.find(x=>x.id==='x1aaaaaa'))`));
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});

test('la caja de texto se maneja igual en los dos chats: Tab, Shift+Enter y Enter', sinNav, async () => {
  const { page: p, errores, cerrar } = await abrir({ estado: { ...estadoChats('claro'), orqSug: 'Creá una tarea' }, archivos: registrosChats, guion });
  try {
    await p.waitForSelector('#chl .om');
    for (const [campo, sug] of [
      ['#chm', 'Creá una tarea'],
      ['#msg', 'Sumá un test para el caso vacío']
    ] as const) {
      if (campo === '#msg') await abrirTarea(p, idsChat.charla);
      await p.focus(campo);
      await p.keyboard.press('Tab');
      assert.equal(await p.inputValue(campo), sug, `Tab completa la sugerencia en ${campo}`);
      await p.keyboard.press('Shift+Enter');
      await p.keyboard.type('y algo más');
      assert.equal(await p.inputValue(campo), sug + '\ny algo más', `Shift+Enter salta de línea en ${campo}`);
    }
    await p.press('#msg', 'Enter');
    assert.equal(await p.inputValue('#msg'), '');
    await hasta(p, `document.querySelector('#dwt').innerText.includes('y algo más')`);
    await hasta(p, S(`S.tareas.find(t=>t.titulo==='Conversación').turnos>0||S.tareas.find(t=>t.titulo==='Conversación').estado!=='revisar'`));
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});

test('lo pendiente para el próximo turno no se atribuye a la persona si lo escribió HiveAgents', sinNav, async () => {
  const e = estadoChats('claro');
  const tarea = (id: string) => e.tareas.find(t => t.id === id) as Record<string, unknown>;
  tarea(idsChat.charla).mensaje = 'Acordate del caso vacío.';
  tarea(idsChat.loop).mensaje = 'La verificación "Revisar" rechazó tu paso. Corregí esto:\n- falta un test';
  const { page: p, errores, cerrar } = await abrir({ estado: e, archivos: registrosChats, guion });
  try {
    await p.waitForSelector('#board .card');
    await abrirTarea(p, idsChat.charla);
    assert.match(await p.innerText('#dwt .om.vos.cola'), /^PENDIENTE\s+Acordate del caso vacío\.\s+⏳ lo recibe en el próximo turno/);
    await p.keyboard.press('Escape');
    await abrirTarea(p, idsChat.loop);
    assert.match(await p.innerText('#dwt .om.vos.cola.auto'), /^HIVEAGENTS\s+La verificación "Revisar" rechazó tu paso/);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});

test('la tarjeta de 🔔 que queda dibujada y la del detalle no se pisan los campos', sinNav, async () => {
  const { page: p, errores, cerrar } = await abrir({ estado: estado(), archivos: registros });
  try {
    await p.waitForSelector('#board .card');
    // 🔔 dibuja la consulta con su campo y, al cerrarse, queda en la página oculta.
    await p.click('#notb');
    await p.waitForSelector('#notl .ec textarea[id^="r-"]');
    await p.fill('#notl .ec textarea[id^="r-"]', 'borrador en 🔔');
    await p.keyboard.press('Escape');
    // En el detalle, la opción va a la caja del chat y no al campo oculto de 🔔.
    await abrirTarea(p, ids.esperando);
    await p.locator('#dwt .ec [data-a=opcion][data-i="1"]').click();
    assert.equal(await p.inputValue('#msg'), 'B');
    assert.equal(await p.inputValue('#notl .ec textarea[id^="r-"]'), 'borrador en 🔔');
    await p.fill('#msg', '');
    await p.keyboard.press('Escape');
    // Y desde 🔔 se responde con su propio campo.
    await p.click('#notb');
    await p.locator('#notl .ec [data-a=opcion][data-i="0"]').click();
    assert.equal(await p.inputValue('#notl .ec textarea[id^="r-"]'), 'A');
    await p.fill('#notl .ec textarea[id^="r-"]', 'A, pero con tests');
    await p.locator('#notl .ec [data-a=responder]').click();
    await hasta(p, S(`S.esc.find(x=>x.id==='x1aaaaaa').respuesta==='A, pero con tests'`));
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});

test('la caja del chat sigue andando en la ventana aparte', sinNav, async () => {
  const { page: p, errores, cerrar } = await abrir({ estado: estadoChats('oscuro'), archivos: registrosChats, guion });
  try {
    await p.waitForSelector('#chl .om');
    const [w] = await Promise.all([p.waitForEvent('popup'), p.click('#chpop')]);
    await w.waitForSelector('#chm');
    await w.fill('#chm', 'Hola desde la otra ventana');
    await w.press('#chm', 'Shift+Enter');
    await w.type('#chm', 'segunda línea');
    await w.press('#chm', 'Enter');
    await hasta(p, S(`S.orqHist.some(m=>m.rol==='vos'&&m.texto==='Hola desde la otra ventana\\nsegunda línea')`));
    assert.equal(await w.inputValue('#chm'), '');
    assert.match(await w.innerText('#chl'), /Hola desde la otra ventana/);
    await w.close();
    await p.waitForSelector('main #inbox #chm');
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
