// La tarjeta de un pedir_ok en el chat y en 🔔, y aprobarlo escribiendo, en la página compilada.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import test from 'node:test';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [],
  esc: [],
  uso: null
};
const plan = (respuesta: string, ...acciones: object[]) => JSON.stringify({ respuesta, acciones });
const push = { tipo: 'pedir_ok', que: 'Pushear la rama', como: 'git push -u origin feature/1' },
  comentar = { tipo: 'pedir_ok', que: 'Comentar el issue 4', como: 'gh issue comment 4 -b listo' };

test('la tarjeta explica las dos formas de aprobar y con varios pedidos hay que elegir', { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
  const { page: p, errores, cerrar } = await abrir({
    estado,
    guion: { orquestador: [plan('Para publicar necesito tu OK.', push), plan('Listo, pusheado.'), plan('Necesito dos OK.', push, comentar), plan('Comentado.')] }
  });
  const foto = async (n: string) => void (process.env.FOTOS && (await p.screenshot({ path: join(process.env.FOTOS, n + '.png') })));
  const pedir = async (s: string) => {
    await p.fill('#chm', s);
    await p.press('#chm', 'Enter');
  };
  try {
    await hasta(p, `!!__archivos['~/.gestos/state.json']&&!!window.__alTocar`);
    await pedir('Publicá');
    await p.waitForSelector('#chl .ec');
    assert.match(await p.innerText('#chl .ec'), /Pushear la rama[\s\S]*git push -u origin[\s\S]*Aprobar[\s\S]*Rechazar[\s\S]*contestá ok o no en el chat/);
    await p.click('#notb');
    assert.match(await p.innerText('#notl .ec'), /Aprobar[\s\S]*Rechazar[\s\S]*respondé ok o no/);
    await foto('uno');
    await p.keyboard.press('Escape');
    await pedir('dale');
    await hasta(p, `document.querySelector('#chl').innerText.includes('Listo, pusheado.')`);
    assert.equal(await p.locator('#chl .ec').count(), 0);
    assert.match(await p.innerText('#chl'), /✓ Aprobado: Pushear la rama/);

    await pedir('Publicá y avisá');
    await hasta(p, `document.querySelectorAll('#chl .ec').length===2`);
    await pedir('ok');
    await hasta(p, `document.querySelectorAll('#chl .ec').length===4`);
    await foto('varios');
    await p.locator('#chl .om').last().locator('.ec', { hasText: 'Comentar' }).getByText('✓ Aprobar').click();
    await hasta(p, `document.querySelector('#chl').innerText.includes('Comentado.')`);
    await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).okOrq?.map(o=>o.estado).join()==='aprobada,abierta,aprobada'`);
    assert.deepEqual(errores, []);
  } finally {
    await cerrar();
  }
});
