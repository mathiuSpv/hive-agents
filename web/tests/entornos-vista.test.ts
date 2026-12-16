// Los entornos en Ajustes y en el detalle de una tarea, en la página compilada.
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Page } from 'playwright-core';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const ID = '4e6a0b9e-9b52-4925-bccd-f7e710ac08c5';
const estado = {
  version: 1,
  config: { orqConfirma: false, comite: false, autoChad: false },
  proyectos: [
    { id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo', entorno: 'windows' },
    { id: 'p2', nombre: 'linux', path: '\\\\wsl.localhost\\Ubuntu\\srv\\x', entorno: 'wsl:Ubuntu' }
  ],
  tareas: [{ id: ID, titulo: 'Alfa', detalle: '', proyectoId: 'p2', rol: 'general', estado: 'revisar', sesion: 's', creada: 1, act: 1 }],
  esc: [],
  uso: null
};
const guardado = (p: Page) => p.evaluate(`JSON.parse(__archivos['~/.gestos/state.json'])`) as Promise<typeof estado & { config: { entorno?: string } }>;
const caso = (nombre: string, guion: object, f: (p: Page) => Promise<void>, archivos?: Record<string, string>, config: object = {}) =>
  test(nombre, { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
    const { page, errores, cerrar } = await abrir({ estado: { ...estado, config: { ...estado.config, ...config } }, guion, archivos });
    try {
      await hasta(page, `!!__archivos['~/.gestos/state.json']&&__registro.some(r=>r[0]==='writeFile'&&r[1].includes('mcp-chad'))`);
      await f(page);
      assert.deepEqual(errores, []);
    } finally {
      await cerrar();
    }
  });

caso('Ajustes muestra qué hay en cada entorno y guarda lo elegido', { distros: ['Ubuntu', 'Debian'], detecta: { Debian: { git: '' } } }, async p => {
  await p.click('[data-a=ajustes]');
  await p.click('[data-a=ajTab][data-id=ava]');
  assert.deepEqual(await p.locator('.a-ent[data-id=p2] option').allInnerTexts(), ['Windows', 'Ubuntu (WSL)'], 'desde otra distro no se ve la carpeta');
  assert.deepEqual(await p.locator('.a-ent[data-id=p1] option').allInnerTexts(), ['Windows', 'Ubuntu (WSL)', 'Debian (WSL)']);
  assert.match(await p.innerText('#a-ents'), /Debian \(WSL\): sin mirar/);
  await p.click('[data-a=entornos]');
  await hasta(p, `/Debian \\(WSL\\): ✓ claude .*sin git/.test(document.querySelector('#a-ents').innerText)`);
  if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
  await p.selectOption('.a-ent[data-id=p1]', 'wsl:Debian');
  await p.selectOption('.a-ent[data-id=""]', 'wsl:Ubuntu');
  await p.click('#dlgf .pri');
  await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).config.entorno==='wsl:Ubuntu'`);
  const g = await guardado(p);
  assert.deepEqual(g.proyectos.map(x => x.entorno), ['wsl:Debian', 'wsl:Ubuntu']);
  await hasta(p, `document.querySelector('#chl').innerText.includes('No encontré git en Debian (WSL)')`);
});
caso('al borrar el programa de Windows sin tener otro, el Orquestador pasa a la distro', { distros: ['Ubuntu'], detecta: { windows: { claude: '' } } }, async p => {
  await p.click('[data-a=ajustes]');
  await p.click('[data-a=ajTab][data-id=ava]');
  await p.fill('#a-claude', '');
  await p.click('#dlgf .pri');
  await hasta(p, `JSON.parse(__archivos['~/.gestos/state.json']).config.entorno==='wsl:Ubuntu'`);
}, undefined, { claude: 'C:\\puente.exe' });
caso('sin WSL, Ajustes no muestra nada nuevo', {}, async p => {
  await p.click('[data-a=ajustes]');
  await p.click('[data-a=ajTab][data-id=ava]');
  assert.equal(await p.locator('.a-ent').count(), 0);
  assert.match(await p.innerText('#dlg [data-s=ava]'), /^Programa claude\n/);
});
caso(
  'el detalle de una tarea de WSL: entorno, archivos relativos, mostrar en Windows y terminal',
  { distros: ['Ubuntu'] },
  async p => {
    await p.click('#board .card:has(.ct:text-is("Alfa"))');
    await p.click('#dwh [data-a=resumen]');
    await p.waitForSelector('.ftab');
    assert.match(await p.innerText('.ftab'), /^[\s\S]*\nsrc\/a\.ts/);
    await p.click('.ftab [data-a=mostrar]');
    await p.click('[data-a=tabR][data-id=det]');
    await p.waitForSelector('.rcont [data-a=terminal]');
    assert.match(await p.innerText('.rcont'), /Ubuntu \(WSL\)/);
    await p.click('.rcont [data-a=terminal]');
    await hasta(p, `__registro.some(r=>r[0]==='terminal')`);
    const r = (await p.evaluate(`__registro.filter(r=>['showItem','terminal'].includes(r[0]))`)) as unknown[][];
    assert.deepEqual(r, [
      ['showItem', '\\\\wsl.localhost\\Ubuntu\\srv\\x\\src\\a.ts'],
      ['terminal', 'C:\\Users\\demo\\.local\\bin\\claude.exe', ['--resume', 's'], '/srv/x', 'Ubuntu']
    ]);
  },
  {
    [`~/.gestos/logs/${ID}.jsonl`]: JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 'a', name: 'Edit', input: { file_path: '/srv/x/src/a.ts', old_string: 'a', new_string: 'b' } }] }
    })
  }
);
