// La app de Linux de punta a punta: el programa compilado, su servidor, Chrome sin ventana y git de verdad. claude es un
// guion que contesta como el real. Todo pasa en una carpeta personal temporal.
import assert from 'node:assert/strict';
import { type ChildProcess, execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { type Browser, chromium, type Page } from 'playwright-core';
import { chromeCompleto, externa, hasta, hayGo } from './pagina.ts';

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
  await hasta(p, `!!window.claude&&document.querySelector('#gate').hidden&&!!document.querySelector('#board *')`, 20000);
}
/** Espera la tarjeta y la toca en el mismo paso: si el tablero se redibuja en el medio, el clic se pierde. */
const abrirTarea = (id: string) => hasta(p, `(c=>!!c&&(c.click(),true))(document.querySelector('#board .card[data-id="${id}"]'))`);
const cerrada = () => new Promise<void>(r => (app.exitCode != null || app.signalCode ? r() : app.once('exit', () => r())));
/** Los tests que preparan el estado guardado lo hacen con la app cerrada, venga de donde venga: abierta, lo pisaría y no dejaría abrir otra. */
async function cerrarApp() {
  app.kill('SIGTERM');
  await cerrada();
}

before(async () => {
  if (skip) return;
  for (const d of [BIN, REPO, join(T, 'nav'), join(CASA, '.gestos')]) mkdirSync(d, { recursive: true });
  execFileSync('go', ['build', '-o', APP, '.'], { cwd: RAIZ, env: { ...process.env, CGO_ENABLED: '0' } });
  guion(join(T, 'nav/google-chrome'), `#!/bin/sh\nexec "${CHROME}" --headless --remote-debugging-port=0 --log-net-log="${T}/red-$$.json" "$@"\n`);
  writeFileSync(join(CASA, '.bash_profile'), `PATH="$HOME/.local/bin:$PATH"\n`);
  // Con "colgate" en el pedido deja corriendo un hijo que ignora SIGTERM y otro en otra sesión.
  guion(
    join(BIN, 'claude'),
    `#!/bin/bash
printf '%s\\n' "$*" >> "$HOME/args.txt"
pedido=$(cat)
# Con "mudo" avisa que abrió la sesión y no contesta.
case "$pedido" in *mudo*)
  printf '%s' "$pedido" > "$HOME/mudo-$(sed -n 's/.*--session-id \\([^ ]*\\).*/\\1/p' <<< "$*")"
  echo '{"type":"system","subtype":"init"}'
  exec sleep 7774 ;;
esac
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
  spawnSync('pkill', ['-KILL', '-f', 'sleep 777[1234]']);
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
  await abrirTarea('aaaaaaaa-1');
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
  // Al cerrarla se cuentan los archivos que tocó, con mayúsculas.
  // El índice los lee del registro, que se escribe cada 800 ms, y se actualiza unos segundos después.
  let tocados: unknown[] = [];
  for (const fin = Date.now() + 15000; !tocados.length && Date.now() < fin; await new Promise(r => setTimeout(r, 100)))
    tocados = (await p.evaluate(`claude.use('desktop').then(d=>d.idx.arch('aaaaaaaa-1'))`)) as unknown[];
  assert.deepEqual(tocados, [join(REPO, 'Uno.txt')]);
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
  // El clic cierra la ventana donde se hace: va después de contestar, o Playwright la ve cerrarse a mitad del clic.
  const volver = (c: Page) => c.evaluate(`void setTimeout(()=>document.querySelector('#chpop').click())`);
  // El detalle de la tarea tapa el botón. El primer Escape sale del resumen.
  await p.keyboard.press('Escape');
  await p.keyboard.press('Escape');
  await p.waitForSelector('#dw', { state: 'hidden' });
  await p.click('#chpop');
  await (await chat()).waitForSelector('#inbox #chf');
  await espera(() => estado().config.chatAparte === true, 'guardar que está aparte');
  await volver(await chat());
  await p.waitForSelector('main #inbox');
  await espera(() => b.contexts()[0]!.pages().length === 1 && estado().config.chatAparte === false, 'volver');
  const e = estado();
  e.config.chatAparte = true;
  writeFileSync(ESTADO, JSON.stringify(e));
  await p.reload();
  const c = await chat();
  await c.waitForSelector('#inbox #chf');
  if (process.env.FOTO) await p.screenshot({ path: process.env.FOTO });
  await volver(c);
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
  const antes = estado().tareas;
  await cerrarApp();
  assert.equal(app.exitCode, 0);
  await espera(() => !vive('--user-data-dir=' + CASA), 'cerrar Chrome');
  assert.deepEqual(estado().tareas, antes);
});
test('al cerrar la ventana termina la app, sin dejar agentes corriendo', { skip }, async () => {
  await cerrarApp();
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
test('si se cierra sin que el agente conteste, al volver sabe por la sesión de claude si le llegó el pedido', { skip }, async () => {
  await cerrarApp();
  const e = estado(),
    base = { ...e.tareas[0], estado: 'encola', sesion: undefined, worktree: undefined };
  e.tareas = ['cccccccc-3', 'dddddddd-4'].map((id, i) => ({ ...base, id, titulo: 'Muda ' + i, detalle: 'mudo ' + i }));
  writeFileSync(ESTADO, JSON.stringify(e));
  await abrir();
  const mudos = () => readdirSync(CASA).filter(f => f.startsWith('mudo-'));
  await espera(() => mudos().length === 2 && estado().tareas.every((t: { estado: string }) => t.estado === 'curso'), 'arrancar las dos');
  const sesiones = estado().tareas.map((t: { sesion: string }) => t.sesion) as string[];
  // Solo la primera llegó a guardar el pedido en su sesión.
  const S = join(CASA, '.claude/projects/demo');
  mkdirSync(S, { recursive: true });
  const content = readFileSync(join(CASA, 'mudo-' + sesiones[0]), 'utf8');
  writeFileSync(join(S, sesiones[0] + '.jsonl'), JSON.stringify({ type: 'user', message: { role: 'user', content }, timestamp: new Date().toISOString() }) + '\n');
  await cerrarApp();
  await abrir();
  await espera(() => estado().tareas.every((t: { estado: string; dudoso?: object }) => t.estado === 'interrumpida' && !t.dudoso), 'revisar las sesiones');
  assert.deepEqual(estado().tareas.map((t: { sesion: string | null }) => t.sesion), [sesiones[0], null]);
  rmSync(join(CASA, 'args.txt'));
  for (const id of ['cccccccc-3', 'dddddddd-4']) {
    await abrirTarea(id);
    await p.locator('#dw [data-a=iniciar], #dw [data-a=reanudar]').first().click();
  }
  await espera(() => estado().tareas[0].estado === 'revisar' && mudos().length === 3, 'retomar');
  const args = readFileSync(join(CASA, 'args.txt'), 'utf8');
  assert.match(args, new RegExp('--resume ' + sesiones[0]));
  assert.ok(!args.includes(sesiones[1]!), 'la que no llegó empieza una sesión nueva');
});
test('ni la página ni su navegador se conectaron a nada de afuera', { skip }, async () => {
  app.kill('SIGTERM');
  await cerrada();
  const redes = readdirSync(T).filter(f => f.startsWith('red-'));
  assert.ok(redes.length);
  for (const f of redes) {
    const urls = [...readFileSync(join(T, f), 'utf8').matchAll(/"url":"(\w+:[^"]+)"/g)].map(m => m[1]!);
    assert.ok(urls.some(u => u.endsWith('/app.js')), 'el registro tiene lo que pidió la página');
    assert.deepEqual([...new Set(urls.filter(externa))], []);
  }
});
