// Capturas para comparar el aspecto entre dos versiones.
//   node tests/capturas.ts sacar <carpeta>            (INDICE=<ruta> usa otro index.html)
//   node tests/capturas.ts comparar <base> <nueva>    falla si algún píxel difiere más de 3 niveles sobre 255
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { abrir, AHORA, hasta, navegador } from './pagina.ts';
import { estado, estadoChats, ids, idsChat, registros, registrosChats } from './datos.ts';

const TOLERANCIA = 3;

async function sacar(dir: string) {
  mkdirSync(dir, { recursive: true });
  const { page: p, errores, cerrar } = await abrir({ estado: estado(), archivos: registros });
  const foto = async (n: string, q: Page = p) => {
    await q.mouse.move(0, 0);
    await q.waitForTimeout(250);
    await q.screenshot({ path: join(dir, n + '.png'), animations: 'disabled', caret: 'hide' });
  };
  await p.waitForTimeout(1200);
  for (const tema of ['oscuro', 'claro']) {
    await foto(tema + '-tablero');
    await p.click('[data-a=verTraza][data-id=m2]');
    await foto(tema + '-traza');
    await p.click('[data-a=verTraza][data-id=m2]');
    await p.click('[data-a=citar][data-id=m2]');
    await foto(tema + '-cita');
    await p.click('[data-a=sinCita]');
    await p.click(`#board .card[data-id="${ids.revisar}"]`);
    await foto(tema + '-detalle');
    for (const f of ['msg', 'arch', 'cmd', 'bloq']) {
      await p.click(`[data-a=filtro][data-id=${f}]`);
      await foto(`${tema}-detalle-${f}`);
    }
    await p.click('[data-a=filtro][data-id=todo]');
    await p.click('#dwh [data-a=resumen]');
    for (const k of ['arch', 'cons', 'det']) {
      await p.click(`[data-a=tabR][data-id=${k}]`);
      await foto(`${tema}-resumen-${k}`);
    }
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    for (const k of ['comite', 'hijo', 'esperando', 'permiso'] as const) {
      await p.click(`#board .card[data-id="${ids[k]}"]`);
      await foto(`${tema}-detalle-${k}`);
      if (k === 'hijo') {
        await p.click('#dwh [data-a=credencial]');
        await foto(`${tema}-credencial`);
        await p.click('[data-a=cerrarDlg]');
      }
      await p.keyboard.press('Escape');
    }
    await p.click('#notb');
    await foto(tema + '-notificaciones');
    await p.keyboard.press('Escape');
    await p.click('[data-a=ajustes]');
    for (const k of ['agt', 'con', 'com', 'ava', 'gen']) {
      await p.click(`[data-a=ajTab][data-id=${k}]`);
      await foto(`${tema}-ajustes-${k}`);
    }
    if (tema === 'oscuro') await p.click('[data-a=tema][data-id=claro]');
    await p.click('[data-a=cerrarDlg]');
  }
  await p.setViewportSize({ width: 820, height: 900 });
  await foto('angosta');
  await p.setViewportSize({ width: 1440, height: 900 });
  const [w] = await Promise.all([p.waitForEvent('popup'), p.click('#chpop')]);
  await w.setViewportSize({ width: 560, height: 820 });
  await w.waitForTimeout(600);
  await w.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await foto('chat-aparte', w);
  await w.close();
  await p.waitForTimeout(300);
  await foto('chat-devuelto');
  await cerrar();
  if (errores.length) throw new Error('La página tuvo errores:\n' + errores.join('\n'));
  for (const tema of ['oscuro', 'claro']) await chats(dir, tema);
  for (const tema of ['oscuro', 'claro']) await extras(dir, tema);
  console.log(`${readdirSync(dir).length} capturas en ${dir}`);
}

/** El chat general y el de cada clase de tarea, con un agente trabajando. */
async function chats(dir: string, tema: string) {
  const { page: p, errores, cerrar } = await abrir({
    estado: estadoChats(tema),
    archivos: registrosChats,
    guion: { agentes: { 'Trabajando ahora': [{ texto: 'Listo.', freno: 'nunca' }] } }
  });
  const foto = async (n: string) => {
    await p.mouse.move(0, 0);
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(dir, `chat-${tema}-${n}.png`), animations: 'disabled', caret: 'hide' });
  };
  try {
    await p.waitForTimeout(1200);
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).tareas.some(t=>t.estado==='curso')`);
    await p.evaluate(() => document.getElementById('chl')!.scrollTo(0, 0));
    await foto('general-arriba');
    await p.evaluate(() => document.getElementById('chl')!.scrollTo(0, 1e9));
    await foto('general');
    for (const [k, id] of Object.entries(idsChat)) {
      // Un paso de workflow no tiene tarjeta: se abre desde su workflow.
      if (k === 'paso') {
        await p.click(`#board .card[data-id="${idsChat.flujo}"]`);
        await p.click(`#dwt [data-a=abrir][data-id="${id}"]`);
      } else await p.click(`#board .card[data-id="${id}"]`);
      await p.waitForTimeout(300);
      await foto(k);
      if (k === 'charla') {
        await p.evaluate(() => document.getElementById('dwb')!.scrollTo(0, 0));
        await foto(k + '-arriba');
      }
      await p.keyboard.press('Escape');
    }
  } finally {
    await cerrar();
  }
  if (errores.length) throw new Error('La página tuvo errores:\n' + errores.join('\n'));
}

/** Lo que no sale en las otras: ephemerals, la solapa Loop del resumen y el diálogo de la credencial. */
async function extras(dir: string, tema: string) {
  const e = estadoChats(tema);
  const efi = (id: string, estado: string, x: object) => ({ id, proyectoId: 'p1', pedido: '¿De dónde sale el **timeout**?', estado, creada: AHORA - 9e5, act: AHORA - 6e5, ...x });
  const { page: p, errores, cerrar } = await abrir({
    estado: {
      ...e,
      efimeras: [
        efi('efi-aaaaaaaa', 'revisar', { resultado: 'Sale de `config.yml`:\n\n| Dónde | Valor |\n|---|---|\n| config | 30 s |', durMs: 42000 }),
        efi('efi-bbbbbbbb', 'interrumpida', { pedido: 'Revisá el pipeline', error: 'No hay conexión con el servidor' })
      ]
    },
    archivos: registrosChats
  });
  const foto = async (n: string) => {
    await p.mouse.move(0, 0);
    await p.waitForTimeout(250);
    await p.screenshot({ path: join(dir, `extra-${tema}-${n}.png`), animations: 'disabled', caret: 'hide' });
  };
  try {
    await p.waitForTimeout(1200);
    await foto('tablero');
    for (const k of ['efi-aaaaaaaa', 'efi-bbbbbbbb']) {
      await p.click(`#board .card[data-id="${k}"]`);
      await foto(k);
      await p.keyboard.press('Escape');
    }
    await p.click(`#board .card[data-id="${idsChat.loop}"]`);
    await p.click('#dwh [data-a=resumen]');
    await foto('resumen-loop');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
    await p.click(`#board .card[data-id="${idsChat.flujo}"]`);
    await p.click('#dwh [data-a=resumen]');
    await foto('resumen-flujo');
    await p.keyboard.press('Escape');
    await p.keyboard.press('Escape');
  } finally {
    await cerrar();
  }
  if (errores.length) throw new Error('La página tuvo errores:\n' + errores.join('\n'));
}

async function comparar(a: string, b: string) {
  const br = await chromium.launch(navegador),
    p = await br.newPage();
  const uri = (f: string) => 'data:image/png;base64,' + readFileSync(f).toString('base64');
  const A = readdirSync(a).sort(),
    B = readdirSync(b).sort();
  let mal = 0;
  if (A.join() !== B.join()) throw new Error('Las carpetas no tienen las mismas capturas');
  for (const n of A) {
    const r = await p.evaluate(
      async ([x, y]) => {
        const px = async (u: string) => {
          const i = new Image();
          i.src = u;
          await i.decode();
          const c = new OffscreenCanvas(i.width, i.height),
            g = c.getContext('2d')!;
          g.drawImage(i, 0, 0);
          return { w: i.width, h: i.height, d: g.getImageData(0, 0, i.width, i.height).data };
        };
        const [m, k] = [await px(x!), await px(y!)];
        if (m.w !== k.w || m.h !== k.h) return { max: 255, n: -1 };
        let max = 0,
          n = 0;
        for (let i = 0; i < m.d.length; i++) {
          const d = Math.abs(m.d[i]! - k.d[i]!);
          if (d > max) max = d;
          if (d) n++;
        }
        return { max, n };
      },
      [uri(join(a, n)), uri(join(b, n))]
    );
    if (r.max > TOLERANCIA) {
      mal++;
      console.log(`DISTINTA ${n}: hasta ${r.max} niveles, ${r.n} valores`);
    }
  }
  await br.close();
  console.log(`${A.length} comparadas, ${mal} distintas`);
  if (mal) process.exit(1);
}

const [orden, x, y] = process.argv.slice(2);
if (orden === 'sacar' && x) await sacar(x);
else if (orden === 'comparar' && x && y) await comparar(x, y);
else {
  console.error('Uso: node tests/capturas.ts sacar <carpeta> | comparar <base> <nueva>');
  process.exit(2);
}
