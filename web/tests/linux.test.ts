// La app de Linux de punta a punta: el programa compilado, su servidor, Chrome sin ventana y git de verdad. claude es un
// guion que contesta como el real. Todo pasa en una carpeta personal temporal.
import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { chromeCompleto, hasta, hayGo } from './pagina.ts';

const RAIZ = join(import.meta.dirname, '../..');
const CHROME = chromeCompleto;
const skip = process.platform !== 'linux' ? 'es de Linux' : !CHROME ? 'falta el navegador de prueba completo' : !hayGo ? 'falta go' : false;
const T = skip ? '' : mkdtempSync(join(tmpdir(), 'hive-')),
  CASA = join(T, 'casa'),
  BIN = join(CASA, '.local/bin'),
  REPO = join(CASA, "Mi Repo d'Año $x"),
  APP = join(T, 'hiveagents'),
  ESTADO = join(CASA, '.gestos/state.json');
const guion = (ruta: string, s: string) => (writeFileSync(ruta, s), chmodSync(ruta, 0o755));
// El PATH es el mínimo: claude solo aparece si la app lee el del perfil. El bus de escritorio apunta a la nada para no avisar de verdad.
const ENV = { HOME: CASA, SHELL: '/bin/bash', PATH: `${T}/nav:/usr/bin:/bin`, DBUS_SESSION_BUS_ADDRESS: `unix:path=${T}/nada`, LANG: 'C.UTF-8' };
const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=a', '-c', 'user.email=a@x.test', ...a], { cwd: REPO, env: ENV }).toString();
const estado = () => JSON.parse(readFileSync(ESTADO, 'utf8'));
const vive = (texto: string) => spawnSync('pgrep', ['-f', texto]).status === 0;
async function espera(f: () => boolean, que: string, ms = 15000) {
  for (const fin = Date.now() + ms; Date.now() < fin; await new Promise(r => setTimeout(r, 50))) if (f()) return;
  assert.fail('no pasó a tiempo: ' + que);
}

let app: ChildProcess, b: Browser, p: Page;
let errores = '';
async function abrir() {
  const puerto = join(CASA, '.gestos/ventana/DevToolsActivePort');
  rmSync(puerto, { force: true });
  app = spawn(APP, { env: ENV, stdio: ['ignore', 'ignore', 'pipe'] });
  app.stderr!.on('data', d => (errores += d));
  await espera(() => existsSync(puerto) && /^\d+\n/.test(readFileSync(puerto, 'utf8')), 'abrir Chrome: ' + errores);
  b = await chromium.connectOverCDP('http://127.0.0.1:' + readFileSync(puerto, 'utf8').split('\n')[0]);
  await espera(() => b.contexts()[0]!.pages().some(x => x.url().startsWith('http://127.0.0.1')), 'abrir la página');
  p = b.contexts()[0]!.pages().find(x => x.url().startsWith('http://127.0.0.1'))!;
  await p.route(/fonts\.g/, r => r.abort());
  await hasta(p, `!!window.claude&&document.querySelector('#gate').hidden&&!!document.querySelector('#board *')`, 20000);
}
const cerrada = () => new Promise<void>(r => (app.exitCode != null || app.signalCode ? r() : app.once('exit', () => r())));

before(async () => {
  if (skip) return;
  for (const d of [BIN, REPO, join(T, 'nav'), join(CASA, '.gestos')]) mkdirSync(d, { recursive: true });
  execFileSync('go', ['build', '-o', APP, '.'], { cwd: RAIZ, env: { ...process.env, CGO_ENABLED: '0' } });
  guion(join(T, 'nav/google-chrome'), `#!/bin/sh\nexec "${CHROME}" --headless --remote-debugging-port=0 "$@"\n`);
  writeFileSync(join(CASA, '.bash_profile'), `PATH="$HOME/.local/bin:$PATH"\n`);
  // Con "colgate" en el pedido deja corriendo un hijo que ignora SIGTERM y otro en otra sesión.
  guion(
    join(BIN, 'claude'),
    `#!/bin/bash
printf '%s\\n' "$*" >> "$HOME/args.txt"
pedido=$(cat)
case "$*" in
  *--resume*) echo "retomada en $PWD" >> Uno.txt; fin=retomada ;;
  *Orquestador*) fin='{\\"respuesta\\":\\"ok\\",\\"acciones\\":[]}' ;;
  *) echo cambio >> Uno.txt; fin=lista
     echo '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"1","name":"Edit","input":{"file_path":"'"$PWD"'/Uno.txt","old_string":"a","new_string":"b"}}]}}'
     case "$pedido" in *colgate*) setsid sleep 7771 & (trap '' TERM; exec sleep 7772) & sleep 7773 ;; esac ;;
esac
echo '{"type":"result","result":"'"$fin"'","is_error":false,"num_turns":1,"duration_ms":5}'
`
  );
  git('init', '-qb', 'main');
  writeFileSync(join(REPO, 'Uno.txt'), 'uno\n');
  git('add', '.');
  git('commit', '-qm', 'uno');
  const tarea = { proyectoId: 'p', rol: 'general', estado: 'nueva', creada: Date.now(), act: 1 };
  writeFileSync(
    ESTADO,
    JSON.stringify({
      version: 1,
      config: { orqConfirma: false, comite: false, autoChad: false, panel: false, permisos: '' },
      proyectos: [{ id: 'p', nombre: 'demo', path: REPO }],
      tareas: [{ ...tarea, id: 'aaaaaaaa-1', titulo: 'Alfa', detalle: 'colgate' }],
      esc: [],
      uso: null
    })
  );
  await abrir();
});
after(async () => {
  if (skip) return;
  app?.kill('SIGKILL');
  await b?.close().catch(() => {});
  spawnSync('pkill', ['-KILL', '-f', T]);
  spawnSync('pkill', ['-KILL', '-f', 'sleep 777[123]']);
  rmSync(T, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
});

test('encuentra claude con el PATH del perfil e informa el sistema', { skip }, async () => {
  assert.equal(await p.evaluate(`claude.use('desktop').then(d=>d.os.sistema())`), 'linux');
  const d = (await p.evaluate(`claude.use('desktop').then(d=>d.entorno.detectar(''))`)) as Record<string, string>;
  assert.deepEqual([d.claude, d.home, d.casa, d.falla], [join(BIN, 'claude'), CASA, CASA, '']);
  assert.match(d.git!, /^\/.*git$/);
});
test('la dirección no deja la clave a la vista y la página no la muestra', { skip }, async () => {
  assert.equal(new URL(p.url()).hash, '');
  const linea = spawnSync('pgrep', ['-af', '--', '--app=http://127']).stdout.toString(),
    codigo = /#gx=(\w+)/.exec(linea)![1];
  const clave = (await p.evaluate(`sessionStorage.getItem('gx')`)) as string;
  assert.ok(clave.length >= 26 && clave !== codigo);
  const otra = (c: string) => p.evaluate(`new Promise(r=>{const w=new WebSocket('ws://'+location.host+'/gx?clave=${c}');w.onopen=()=>r('entró');w.onerror=()=>r('no')})`);
  assert.equal(await otra(codigo!), 'no', 'el código ya se usó');
});
test('una tarea se inicia, muestra sus cambios, se cancela con todos sus procesos y se retoma', { skip }, async () => {
  // La página ya abrió, pero las tarjetas aparecen recién cuando termina de leer el estado.
  await p.locator('#board .card').first().evaluate((e: HTMLElement) => e.click());
  await p.waitForSelector('#dwh [data-a]');
  await p.locator('#dw [data-a=iniciar], #dw [data-a=reanudar]').first().click();
  await espera(() => vive('sleep 7773') && vive('sleep 7772') && vive('sleep 7771'), 'arrancar claude');
  await p.click('#dwh [data-a=resumen]');
  await p.waitForSelector('.ftab');
  assert.match(await p.innerText('.ftab'), /\nUno\.txt/);
  assert.match(git('status', '--porcelain'), /Uno\.txt/);
  await p.locator('[data-a=detener]').first().click();
  await espera(() => !vive('sleep 777[123]'), 'cortar a los hijos');
  await espera(() => estado().tareas[0].estado === 'interrumpida', 'quedar interrumpida');
  await p.locator('#dw [data-a=iniciar], #dw [data-a=reanudar]').first().click();
  await espera(() => estado().tareas[0].estado === 'revisar', 'terminar');
  assert.match(readFileSync(join(REPO, 'Uno.txt'), 'utf8'), /retomada en .*\/Mi Repo d'Año \$x\n$/);
});
test('al cerrar una tarea cuenta los archivos que tocó, con mayúsculas', { skip }, async () => {
  assert.deepEqual(await p.evaluate(`claude.use('desktop').then(d=>d.idx.arch('aaaaaaaa-1'))`), [join(REPO, 'Uno.txt')]);
});
test('un archivo soltado da su ruta real', { skip }, async () => {
  const f = join(CASA, 'año & notas.txt');
  writeFileSync(f, 'x');
  await p.evaluate(`document.body.insertAdjacentHTML('beforeend','<input type=file id=prueba>')`);
  // setInputFiles manda el contenido, sin la ruta. Así queda como cuando la persona suelta el archivo.
  const s = await b.contexts()[0]!.newCDPSession(p);
  const { result } = await s.send('Runtime.evaluate', { expression: `document.querySelector('#prueba')` });
  await s.send('DOM.setFileInputFiles', { files: [f], objectId: result.objectId });
  const r = await p.evaluate(`new Promise(r=>{const a=window.gx_drop;window.gx_drop=(i,R)=>r(R);const F=[...document.querySelector('#prueba').files,new File(['x'],'captura.png')];chrome.webview.postMessageWithAdditionalObjects('gx_drop:d99',F)})`);
  assert.deepEqual(r, [f, '']);
});
test('el chat aparte se abre, también solo al recargar, y vuelve', { skip }, async () => {
  const chat = async () => {
    await espera(() => b.contexts()[0]!.pages().length === 2, 'abrir el chat');
    return b.contexts()[0]!.pages().find(x => x !== p)!;
  };
  // El detalle de la tarea tapa el botón. El primer Escape sale del resumen.
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#dw', { state: 'hidden' });
  await p.click('#chpop');
  await (await chat()).waitForSelector('#inbox #chf');
  await espera(() => estado().config.chatAparte === true, 'guardar que está aparte');
  await (await chat()).click('#chpop');
  await p.waitForSelector('main #inbox');
  await espera(() => b.contexts()[0]!.pages().length === 1 && estado().config.chatAparte === false, 'volver');
  const e = estado();
  e.config.chatAparte = true;
  writeFileSync(ESTADO, JSON.stringify(e));
  await p.reload();
  const c = await chat();
  await c.waitForSelector('#inbox #chf');
  if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
  await c.click('#chpop');
  await p.waitForSelector('main #inbox');
  await espera(() => b.contexts()[0]!.pages().length === 1, 'volver otra vez');
});
test('una segunda instancia no abre otra', { skip }, () => {
  const r = spawnSync(APP, { env: ENV, timeout: 10000 });
  assert.equal(r.status, 0);
  assert.equal(b.contexts()[0]!.pages().length, 1);
});
test('al recargar se vuelve a conectar, y al salir guarda y cierra todo', { skip }, async () => {
  await p.reload();
  await hasta(p, `document.querySelector('#gate').hidden&&!!document.querySelector('#board .card')`, 20000);
  app.kill('SIGTERM');
  await cerrada();
  assert.equal(app.exitCode, 0);
  await espera(() => !vive('--user-data-dir=' + CASA), 'cerrar Chrome');
  assert.equal(estado().tareas[0].estado, 'revisar');
});
test('al cerrar la ventana termina la app, sin dejar agentes corriendo', { skip }, async () => {
  const e = estado();
  Object.assign(e.tareas[0], { id: 'bbbbbbbb-2', estado: 'encola', sesion: undefined, detalle: 'colgate ' + 'ñ'.repeat(1e5) });
  writeFileSync(ESTADO, JSON.stringify(e));
  await abrir();
  await espera(() => vive('sleep 7773'), 'arrancar lo que estaba en cola');
  // Un cambio justo antes de cerrar: menos de lo que tarda una persona en llegar a la cruz.
  await p.evaluate(`document.querySelector('[data-a=ajustes]').click()`);
  await p.waitForSelector('[data-a=tema][data-id=claro]');
  assert.notEqual(estado().config.tema, 'claro');
  await p.evaluate(`document.querySelector('[data-a=tema][data-id=claro]').click()`);
  await new Promise(r => setTimeout(r, 200));
  await p.close();
  await cerrada();
  assert.equal(app.exitCode, 0);
  assert.ok(!vive('sleep 777[123]'), 'cortó a los agentes');
  assert.equal(estado().config.tema, 'claro', 'guardó lo último');
  assert.deepEqual(readdirSync(join(CASA, '.local/share/applications')), ['hiveagents.desktop']);
});
