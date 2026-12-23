// Los mensajes del Orquestador a una tarea que todavía no arrancó, que espera en la cola o que quedó interrumpida.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Recibida } from '../src/dominio/acciones.ts';
import { detectados } from '../src/dominio/entornos.ts';
import { base, ponerEstado, ponerHome, procs, S } from '../src/dominio/estado.ts';
import { avisoSiguio } from '../src/dominio/escalaciones.ts';
import { snapshot } from '../src/dominio/prompts.ts';
import type { Escalacion, Estado, Tarea } from '../src/dominio/tipos.ts';
import { encolar, entregar, retomarTareas } from '../src/dominio/tareas.ts';
import { SESION_GRACIA } from '../src/puente/claude.ts';
import { conectar } from '../src/puente/escritorio.ts';
import { leerEstado } from '../src/puente/persistencia.ts';
import { ejecutarPlan } from '../src/servicios/acciones.ts';
import { detener } from '../src/servicios/agentes.ts';
import '../src/servicios/arranque.ts';
import { guardarPendiente } from '../src/servicios/guardado.ts';
import { orq } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { escritorioFalso, type ProcFalso } from './escritorio-falso.ts';

let d: ReturnType<typeof escritorioFalso>;
let n = 0;
const asentar = () => new Promise<void>(r => setTimeout(r, 5));
const tarea = (x: Partial<Tarea> = {}): Tarea => {
  const t: Tarea = {
    id: `t${++n}-0000`,
    nombre: 'Agent-' + String(n).padStart(3, 'A'),
    titulo: 'tarea ' + n,
    detalle: 'pedido original',
    proyectoId: 'p',
    rol: 'general',
    estado: 'nueva',
    creada: n,
    act: n,
    colaT: n,
    ...x
  };
  S.tareas.push(t);
  return t;
};
/** Ejecuta un plan del Orquestador y devuelve el resultado de cada acción. */
async function plan(acciones: Recibida[], persona = true) {
  const m = { id: 'm', rol: 'orq' as const, texto: '', t: 0, acciones, resultados: [] as string[] };
  await ejecutarPlan(m, persona);
  await asentar();
  return m.resultados;
}
const mensaje = (t: { id: string }, texto: string): Recibida => ({ tipo: 'mensaje', tarea: t.id, texto });
const iniciar = (t: { id: string }): Recibida => ({ tipo: 'iniciar', tarea: t.id });
const procDe = (t: Tarea) => d.procs.filter(p => p.args.includes(t.sesion || '-')).at(-1)!;
const linea = (p: ProcFalso, o: object) => p.ev('stdout', JSON.stringify(o) + '\n');
async function termina(p: ProcFalso) {
  linea(p, { type: 'system', subtype: 'init' });
  linea(p, { type: 'result', result: 'Listo.' });
  p.ev('close', 0);
  await asentar();
}
/** Deja a la tarea preparando el arranque, quieta en la lectura del MCP, y devuelve cómo destrabarla. */
async function preparando(t: Tarea) {
  let seguir = () => {};
  d.frenarLectura(new Promise<void>(r => (seguir = r)));
  planificar();
  await asentar();
  assert.equal(procs.get(t.id), null);
  return async () => {
    seguir();
    await asentar();
  };
}

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  orq.ocupado = false;
  ponerHome('C:\\Users\\x');
  const e: Estado = { ...base(), proyectos: [{ id: 'p', nombre: 'demo', path: 'C:\\demo' }] };
  ponerEstado({ ...e, config: { ...e.config, comite: false, autoChad: false, panel: false } });
});

test('los mensajes a una tarea nueva se suman al pedido en orden, sin arrancarla, y le llegan al iniciarla', async () => {
  const t = tarea();
  assert.deepEqual(await plan([mensaje(t, 'primero')]), ['ok']);
  assert.deepEqual(await plan([mensaje(t, 'segundo')]), ['ok']);
  assert.deepEqual([t.estado, t.sesion, d.procs.length], ['nueva', undefined, 0]);
  assert.match(t.detalle, /^pedido original[\s\S]*primero[\s\S]*segundo$/);
  assert.deepEqual(await plan([iniciar(t)]), ['ok']);
  assert.equal(t.estado, 'curso');
  assert.match(procDe(t).entrada, /pedido original[\s\S]*primero[\s\S]*segundo/);
});
test('lo que se sumó sigue ahí después de cerrar y abrir la app', async () => {
  await plan([mensaje(tarea(), 'no te olvides')]);
  await guardarPendiente();
  ponerEstado((await leerEstado()).datos as Estado);
  const t = S.tareas[0]!;
  await plan([iniciar(t)]);
  assert.match(procDe(t).entrada, /pedido original[\s\S]*no te olvides/);
});
for (const [caso, x] of [
  ['nueva', { estado: 'nueva' }],
  ['interrumpida sin sesión', { estado: 'interrumpida', sesion: null }],
  ['interrumpida con sesión', { estado: 'interrumpida', sesion: 's-vieja' }]
] as const)
  test(`mensaje e iniciar en el mismo plan, en cualquier orden: ${caso}`, async () => {
    for (const orden of ['antes', 'después', 'en el medio']) {
      const t = tarea({ ...x, ...('sesion' in x && x.sesion && { sesion: 's-' + orden }) }),
        m = mensaje(t, 'hola ' + orden),
        otro = mensaje(t, 'otro ' + orden),
        acciones = orden === 'antes' ? [m, otro, iniciar(t)] : orden === 'después' ? [iniciar(t), m, otro] : [m, iniciar(t), otro];
      assert.deepEqual(await plan(acciones), ['ok', 'ok', 'ok'], orden);
      const L = d.procs.filter(p => p.args.includes(t.sesion || '-'));
      assert.equal(L.length, 1, orden);
      assert.match(L[0]!.entrada, new RegExp(`hola ${orden}[\\s\\S]*otro ${orden}`));
      assert.deepEqual([t.estado, t.mensaje], ['curso', null]);
    }
  });
test('una tarea en cola recibe los mensajes cuando le toca, sin perder su lugar', async () => {
  S.config.maxPar = 1;
  const ocupa = tarea({ estado: 'encola' }),
    nueva = tarea({ estado: 'encola' }),
    vieja = tarea({ estado: 'encola', sesion: 's-vieja', mensaje: 'cero' });
  planificar();
  await asentar();
  const colas = [nueva.colaT, vieja.colaT];
  assert.deepEqual(await plan([mensaje(nueva, 'uno'), mensaje(nueva, 'dos'), mensaje(vieja, 'uno'), mensaje(vieja, 'dos')]), ['ok', 'ok', 'ok', 'ok']);
  assert.deepEqual([nueva.estado, vieja.estado, d.procs.length], ['encola', 'encola', 1]);
  assert.deepEqual([nueva.colaT, vieja.colaT], colas);
  await termina(procDe(ocupa));
  assert.match(procDe(nueva).entrada, /pedido original[\s\S]*uno[\s\S]*dos/);
  await termina(procDe(nueva));
  assert.match(procDe(vieja).entrada, /^cero\s+uno\s+dos/);
});
test('un mensaje a una interrumpida que nunca arrancó se suma sin arrancarla; si tenía sesión, la retoma', async () => {
  const sin = tarea({ estado: 'interrumpida', error: 'No pude crear el worktree' }),
    con = tarea({ estado: 'interrumpida', sesion: 's-vieja' });
  assert.deepEqual(await plan([mensaje(sin, 'a'), mensaje(con, 'b')]), ['ok', 'ok']);
  assert.deepEqual([sin.estado, con.estado, d.procs.length], ['interrumpida', 'curso', 1]);
  assert.match(sin.detalle, /a$/);
  assert.match(procDe(con).entrada, /^b/);
});
test('un mensaje mientras prepara el arranque llega en ese arranque, una sola vez', async () => {
  for (const x of [{}, { sesion: 's-vieja', mensaje: 'cero' }]) {
    const t = tarea({ estado: 'encola', ...x }),
      antes = d.procs.length,
      seguir = await preparando(t);
    const r = plan([mensaje(t, 'justo'), mensaje(t, 'a tiempo')]);
    await seguir();
    assert.deepEqual(await r, ['ok', 'ok']);
    assert.equal(d.procs.length, antes + 1);
    assert.match(procDe(t).entrada, x.sesion ? /^cero\s+justo\s+a tiempo/ : /pedido original[\s\S]*justo[\s\S]*a tiempo/);
    assert.deepEqual([t.estado, t.mensaje], ['curso', null]);
  }
});
const init = { type: 'system', subtype: 'init' };
const veces = (s: string, q: string) => s.split(q).length - 1;
test('si el proceso se corta sin contestar, el mensaje le llega una sola vez al reanudarla', async () => {
  for (const corte of ['cae', 'detenida'])
    for (const sesion of [undefined, 's-vieja-' + corte])
      for (const hasta of ['lanzado', 'init', 'guardado']) {
        const caso = `${corte}, ${sesion}, ${hasta}`,
          t = tarea({ estado: 'interrumpida', sesion });
        await plan([mensaje(t, 'importante'), iniciar(t)]);
        const p = procDe(t),
          sid = t.sesion;
        if (hasta !== 'lanzado') linea(p, init);
        if (hasta === 'guardado') d.guardaSesion(p);
        if (corte === 'detenida') assert.equal(detener(t), true);
        p.ev('close', 1);
        await asentar();
        // Si llegó, la tarea sigue con su sesión: se le puede escribir.
        assert.deepEqual([t.estado, t.sesion, t.dudoso], ['interrumpida', hasta === 'guardado' ? sid : sesion || null, undefined], caso);
        await plan([iniciar(t)]);
        const q = d.procs.at(-1)!;
        assert.notEqual(q, p);
        assert.equal(veces(q.entrada, 'importante'), hasta === 'guardado' ? 0 : 1, caso);
        assert.equal(q.args.includes('--resume'), !!sesion || hasta === 'guardado', caso);
        await termina(q);
      }
});
test('el mensaje queda guardado hasta un momento después de que el agente contesta', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's' });
  await plan([mensaje(t, 'importante')]);
  linea(procDe(t), init);
  await asentar();
  assert.equal(t.sinLeer?.mensaje, 'importante');
  linea(procDe(t), { type: 'assistant', parent_tool_use_id: 'sub', message: { content: [] } });
  await new Promise(r => setTimeout(r, SESION_GRACIA + 50));
  assert.equal(t.sinLeer?.mensaje, 'importante', 'contestó un subagente');
  linea(procDe(t), { type: 'assistant', message: { content: [] } });
  await asentar();
  assert.equal(t.sinLeer?.mensaje, 'importante');
  await new Promise(r => setTimeout(r, SESION_GRACIA + 50));
  assert.equal(t.sinLeer, undefined);
});
test('si el turno cierra con un error después de contestar, lo recibió: no se repite', async () => {
  const t = tarea({ estado: 'encola' });
  planificar();
  await asentar();
  const p = procDe(t);
  for (const o of [init, { type: 'assistant', message: { content: [] } }, { type: 'result', result: 'límite de uso', is_error: true }]) linea(p, o);
  p.ev('close', 1);
  assert.deepEqual([t.estado, !!t.sesion, t.error], ['interrumpida', true, 'límite de uso']);
  await plan([mensaje(t, 'seguí')]);
  assert.match(procDe(t).entrada, /^seguí/);
});
test('un mensaje que no se puede entregar devuelve el motivo y no cambia nada', async () => {
  const curso = tarea({ estado: 'curso', sesion: 's1' }),
    hecha = tarea({ estado: 'hecha' }),
    reabierta = tarea({ estado: 'revisar' }),
    nueva = tarea(),
    pregunta = tarea({ estado: 'esperando', sesion: 's2' });
  S.esc.push({ id: 'x1', tareaId: pregunta.id, tipo: 'consulta', nivel: 'vos', estado: 'abierta', pregunta: '¿?', contexto: '', opciones: [], trail: [], creada: 1 } as Escalacion);
  S.efimeras = [{ id: 'e1', pedido: 'x', estado: 'revisar', creada: 1, act: 1 } as NonNullable<Estado['efimeras']>[number]];
  const antes = JSON.stringify([S.tareas, S.esc]);
  const r = await plan(
    [mensaje(curso, 'x'), mensaje(hecha, 'x'), mensaje(reabierta, 'x'), mensaje(nueva, '  '), mensaje({ id: 'nada' }, 'x'), mensaje({ id: 'e1' }, 'x'), mensaje(pregunta, 'x')],
    false
  );
  for (const [i, m] of [/trabajando/, /nunca arrancó/, /nunca arrancó/, /Falta el texto/, /No existe/, /Ephemeral/, /la persona/].entries()) assert.match(r[i]!, m);
  assert.equal(JSON.stringify([S.tareas, S.esc]), antes);
});

/** Un responsable con una consulta abierta que volvió a trabajar por una novedad de su equipo. */
async function preguntaYTrabaja() {
  const t = tarea({ estado: 'esperando', sesion: 's-' + n, bandeja: [{ k: 'msg', s: 'novedad', t: 1 }] });
  const x = { id: 'x' + n, tareaId: t.id, tipo: 'consulta', nivel: 'vos', estado: 'abierta', pregunta: '¿A o B?', contexto: '', opciones: [], trail: [], creada: 1 } as Escalacion;
  S.esc.push(x);
  planificar();
  await asentar();
  assert.equal(t.estado, 'curso');
  return { t, responder: { tipo: 'responder', consulta: x.id, texto: 'la A' } as Recibida };
}
test('responder mientras trabaja: lo recibe al terminar el turno, y un mensaje en ese rato se rechaza', async () => {
  const { t, responder } = await preguntaYTrabaja(),
    p = procDe(t);
  assert.deepEqual(await plan([responder]), ['ok']);
  const r = await plan([mensaje(t, 'x'), iniciar(t)]);
  assert.match(r[0]!, /trabajando/);
  assert.notEqual(r[1], 'ok');
  await termina(p);
  assert.notEqual(procDe(t), p);
  assert.match(procDe(t).entrada, /la A/);
});
test('responder mientras trabaja y que se corte antes de abrir la sesión no pierde ni la novedad ni la respuesta', async () => {
  const { t, responder } = await preguntaYTrabaja();
  await plan([responder]);
  procDe(t).ev('close', 1);
  await plan([iniciar(t)]);
  assert.match(procDe(t).entrada, /novedad/);
  await termina(procDe(t));
  assert.match(procDe(t).entrada, /la A/);
});
test('lo que se escribe después de detenerla o sacarla de la cola reemplaza lo cancelado; después de una falla, se suma', async () => {
  for (const [corta, llega] of [
    ['detener', false],
    ['sacar', false],
    ['falla', true]
  ] as const) {
    const t = tarea({ estado: 'interrumpida', sesion: 's-' + corta });
    if (corta === 'sacar') {
      S.config.maxPar = procs.size || 1;
      if (!procs.size) tarea({ estado: 'encola', colaT: 0 });
      await plan([mensaje(t, 'BORRA TODO')]);
      assert.equal(t.estado, 'encola');
      t.estado = 'interrumpida';
      S.config.maxPar = 0;
    } else {
      await plan([mensaje(t, 'BORRA TODO')]);
      if (corta === 'detener') detener(t);
      procDe(t).ev('close', 1);
    }
    await plan([mensaje(t, 'lo nuevo')]);
    const s = procDe(t).entrada;
    assert.match(s, /lo nuevo/, corta);
    assert.equal(s.includes('BORRA TODO'), llega, corta);
  }
});
test('un permiso aprobado sigue valiendo si el proceso se corta antes de abrir la sesión, salvo que la detengan', async () => {
  for (const corte of ['cae', 'detenida']) {
    const t = tarea({ estado: 'esperando', sesion: 's-' + corte });
    S.esc.push({ id: 'p-' + corte, tareaId: t.id, tipo: 'permiso', nivel: 'vos', estado: 'abierta', items: [{ tool: 'Bash', input: { command: 'npm run raro' } }], texto: '', trail: [], creada: 1 } as unknown as Escalacion);
    await plan([{ tipo: 'permiso', consulta: 'p-' + corte, aprobar: true } as Recibida]);
    const p = procDe(t);
    assert.match(p.args.join(' '), /npm run raro/);
    if (corte === 'detenida') detener(t);
    p.ev('close', 1);
    await plan([iniciar(t)]);
    assert.notEqual(procDe(t), p);
    assert.equal(procDe(t).args.join(' ').includes('npm run raro'), corte === 'cae', corte);
  }
});
test('si claude no arranca por el permiso, lo dice, lo saca y se puede retomar sin él', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's' });
  await plan([permisoDe(t)]);
  const p = procDe(t);
  assert.equal(permitido(t), true);
  p.ev('stderr', '"Bash(npm publish…" was read as a value of --allowedTools, not as a prompt');
  p.ev('close', 1);
  await asentar();
  assert.deepEqual([t.estado, t.permisosTurno], ['interrumpida', []]);
  assert.match(t.error!, /no arrancó por el permiso aprobado[\s\S]*sin ese permiso/);
  await plan([iniciar(t)]);
  assert.notEqual(procDe(t), p);
  assert.equal(permitido(t), false);
  assert.match(procDe(t).entrada, /^Un permiso que se te había aprobado no se llegó a usar y ya no vale/);
  assert.doesNotMatch(procDe(t).entrada, /npm publish|jecutalas/);
});
test('un permiso aprobado que no se usó no queda esperando en una tarea hecha', async () => {
  const mensajeViejo = 'La persona aprobó estas acciones para este turno:\nBash: npm publish\nEjecutalas ahora y seguí con la tarea.\n\notra cosa';
  const t = tarea({ estado: 'hecha', sesion: 's', permisosTurno: ['Bash(npm publish)'], mensaje: mensajeViejo });
  retomarTareas();
  assert.deepEqual(await plan([mensaje(t, 'seguí')]), ['ok']);
  assert.equal(permitido(t), false);
  assert.match(procDe(t).entrada, /ya no vale[\s\S]*otra cosa[\s\S]*seguí/);
  assert.doesNotMatch(procDe(t).entrada, /npm publish/);
});
test('si el agente siguió trabajando después del bloqueo, el permiso lo avisa y el agente no lo repite', async () => {
  for (const siguio of [false, true]) {
    const t = tarea({ estado: 'encola', sesion: 's-' + siguio });
    planificar();
    await asentar();
    const p = procDe(t),
      usa = (id: string, name: string, command: string) => linea(p, { type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input: { command } }] } }),
      niega = (id: string) => linea(p, { type: 'system', subtype: 'permission_denied', tool_use_id: id, tool_name: 'Bash' });
    usa('a', 'Bash', 'npm publish');
    niega('a');
    usa('b', 'Read', '');
    usa('c', 'Bash', 'npm publish --otra');
    niega('c');
    if (siguio) usa('d', 'Bash', 'npm run publicar');
    await termina(p);
    const x = S.esc.find(e => e.tareaId === t.id)!;
    assert.equal(x.tipo === 'permiso' && x.siguio, siguio ? 1 : undefined);
    assert.equal(avisoSiguio(x) !== '', siguio);
    await plan([{ tipo: 'permiso', consulta: x.id, aprobar: true } as Recibida]);
    assert.match(procDe(t).entrada, siguio ? /ya las resolviste por otra vía, no las repitas\. Si no, ejecutalas ahora/ : /\nEjecutalas ahora y seguí con la tarea/);
  }
});
test('una tarea sin arrancar que quedó esperando recibe el mensaje y se puede iniciar', async () => {
  const t = tarea({ estado: 'esperando' });
  assert.deepEqual(await plan([mensaje(t, 'hola'), iniciar(t)]), ['ok', 'ok']);
  assert.match(procDe(t).entrada, /hola/);
});
test('el Orquestador ve qué interrumpida nunca arrancó', () => {
  tarea({ estado: 'interrumpida' });
  tarea({ estado: 'interrumpida', sesion: 's' });
  assert.deepEqual(JSON.parse(snapshot()).tareas.map((t: { sin_arrancar?: boolean }) => t.sin_arrancar), [true, undefined]);
});
test('el Orquestador ve por qué se interrumpió cada tarea', () => {
  tarea({ estado: 'interrumpida', error: 'No pude crear el worktree: fatal: x' });
  tarea({ estado: 'interrumpida', sesion: 's' });
  tarea({ estado: 'curso', sesion: 's2' });
  const m = JSON.parse(snapshot()).tareas.map((t: { motivo?: string }) => t.motivo);
  assert.equal(m[0], 'No pude crear el worktree: fatal: x');
  assert.match(m[1], /detuvo la persona/);
  assert.equal(m[2], undefined);
});
test('un mensaje que llega con el pedido ya armado también sale en ese arranque', async () => {
  const D = await (globalThis as any).window.claude.use();
  let seguir = () => {},
    pedidas = 0;
  const freno = new Promise<void>(r => (seguir = r));
  D.idx.rel = async () => (pedidas++, await freno, []);
  const t = tarea({ estado: 'encola' });
  planificar();
  await asentar();
  assert.equal(pedidas, 1);
  await plan([mensaje(t, 'tarde')]);
  seguir();
  await asentar();
  assert.equal(d.procs.length, 1);
  assert.equal(procDe(t).entrada.split('tarde').length, 2);
});
/** Cierra la app y la vuelve a abrir. Con un corte queda lo último que llegó al disco. */
async function reabrir(corte = false) {
  if (!corte) await guardarPendiente();
  procs.clear();
  ponerEstado((await leerEstado()).datos as Estado);
  retomarTareas();
}
for (const salida of ['Salir', 'corte'])
  for (const sesion of [undefined, 's-vieja'])
    for (const hasta of ['lanzado', 'init', 'guardado'])
      test(`cerrar la app sin que el agente conteste no pierde ni repite el mensaje: ${salida}, ${sesion ? 'con sesión previa' : 'sesión nueva'}, ${hasta}`, async () => {
        const id = tarea({ estado: 'interrumpida', sesion }).id;
        await plan([mensaje({ id }, 'importante'), iniciar({ id })]);
        const p = d.procs.at(-1)!,
          llego = hasta === 'guardado';
        if (hasta !== 'lanzado') linea(p, init);
        if (llego) d.guardaSesion(p);
        await reabrir(salida === 'corte');
        const t = S.tareas.find(x => x.id === id)!;
        assert.deepEqual([t.estado, t.sinLeer], [salida === 'corte' ? 'encola' : 'interrumpida', undefined]);
        // Lo nuevo se suma: nadie canceló lo anterior.
        await plan([mensaje(t, 'y esto'), iniciar(t)]);
        const q = d.procs.at(-1)!;
        assert.equal(d.procs.length, 2);
        assert.deepEqual([veces(q.entrada, 'importante'), veces(q.entrada, 'y esto'), veces(q.entrada, 'pedido original')], [llego ? 0 : 1, 1, sesion || llego ? 0 : 1]);
        assert.equal(q.args.includes('--resume'), llego || !!sesion);
        if (llego) assert.ok(q.args.includes(p.args[p.args.findIndex(a => /--(resume|session-id)/.test(a)) + 1]!), 'sigue la misma sesión');
        await termina(q);
        assert.deepEqual([t.estado, t.sinLeer, t.dudoso], ['revisar', undefined, undefined]);
      });
test('lo que guardó una versión anterior sin saber qué buscar se manda de nuevo', async () => {
  const t = tarea({ estado: 'curso', sesion: 's', sinLeer: { nueva: false, mensaje: 'importante' } });
  retomarTareas();
  await plan([iniciar(t)]);
  assert.match(procDe(t).entrada, /^importante/);
});
test('en WSL busca la sesión en la carpeta personal de la distro', async () => {
  const casa = '\\\\wsl.localhost\\Ubuntu\\home\\ana';
  d.hay({ Ubuntu: { claude: '/usr/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa } });
  S.proyectos[0]!.entorno = 'wsl:Ubuntu';
  const t = tarea({ estado: 'encola' });
  planificar();
  await asentar();
  const p = procDe(t);
  d.guardaSesion(p, { casa });
  p.ev('close', 1);
  await asentar();
  await plan([iniciar(t)]);
  assert.notEqual(procDe(t), p);
  assert.equal(procDe(t).args.includes('--resume'), true);
});
test('una tarea marcada hecha a la fuerza justo al arrancar sigue hecha al volver a abrir la app', async () => {
  for (const sesion of [undefined, 's-vieja']) {
    const id = tarea({ estado: 'encola', sesion }).id;
    planificar();
    await asentar();
    assert.deepEqual(await plan([{ tipo: 'hecha', tarea: id, forzar: true } as Recibida]), ['ok']);
    await reabrir();
    const t = S.tareas.find(x => x.id === id)!;
    assert.deepEqual([t.estado, t.error, t.sesion, t.sinLeer], ['hecha', null, sesion || null, undefined]);
  }
});
const permisoDe = (t: Tarea) => {
  const x = { id: 'per' + n, tareaId: t.id, tipo: 'permiso', nivel: 'vos', estado: 'abierta', items: [{ tool: 'Bash', input: { command: 'npm publish' } }], texto: '', trail: [], creada: 1 } as unknown as Escalacion;
  S.esc.push(x);
  return { tipo: 'permiso', consulta: x.id, aprobar: true } as Recibida;
};
const permitido = (t: Tarea) => procDe(t).args.join(' ').includes('npm publish');
test('un permiso aprobado mientras trabaja vale en el turno que se lo avisa, y solo en ese', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's', bandeja: [{ k: 'msg', s: 'novedad', t: 1 }] }),
    aprobar = permisoDe(t);
  planificar();
  await asentar();
  linea(procDe(t), { type: 'system', subtype: 'init' });
  await plan([aprobar]);
  assert.equal(permitido(t), false);
  await termina(procDe(t));
  assert.match(procDe(t).entrada, /aprobó estas acciones/);
  assert.equal(permitido(t), true);
  await termina(procDe(t));
  await plan([mensaje(t, 'seguí')]);
  assert.equal(permitido(t), false);
});
test('escribir otra cosa después de cancelar saca también el permiso', async () => {
  S.config.maxPar = 1;
  tarea({ estado: 'encola', colaT: 0 });
  const t = tarea({ estado: 'esperando', sesion: 's' });
  await plan([permisoDe(t)]);
  assert.equal(t.estado, 'encola');
  t.estado = 'interrumpida';
  S.config.maxPar = 0;
  await plan([mensaje(t, 'mejor no publiques')]);
  assert.doesNotMatch(procDe(t).entrada, /aprobó/);
  assert.equal(permitido(t), false);
});
test('cancelar no pierde las novedades del equipo', async () => {
  S.config.maxPar = 1;
  const ocupa = tarea({ estado: 'encola', colaT: 0 }),
    j = tarea({ estado: 'esperando', sesion: 's-j', bandeja: [{ k: 'consulta', s: 'pregunta del hijo', t: 1 }] });
  planificar();
  await asentar();
  assert.equal(j.estado, 'encola');
  j.estado = 'interrumpida';
  S.config.maxPar = 0;
  await termina(procDe(ocupa));
  await plan([mensaje(j, 'apurate')]);
  assert.match(procDe(j).entrada, /^apurate/);
  await termina(procDe(j));
  assert.match(procDe(j).entrada, /pregunta del hijo/);
});
test('un mensaje a una tarea que sigue trabajando mientras se le lee un artifact le llega al terminar el turno', async () => {
  const t = tarea({ estado: 'encola' });
  planificar();
  await asentar();
  const p = procDe(t);
  linea(p, { type: 'system', subtype: 'init' });
  t.estado = 'esperando'; // lo que hace leer_artifact
  assert.deepEqual(await plan([mensaje(t, 'hola')]), ['ok']);
  assert.equal(d.procs.length, 1);
  await termina(p);
  assert.match(procDe(t).entrada, /hola/);
  assert.notEqual(procDe(t), p);
});
test('un aviso automático no arranca lo que se canceló; después de una falla, se suma y sigue', async () => {
  for (const x of [{ mensaje: 'BORRA TODO' }, { permisosTurno: ['Bash(npm publish)'] }]) {
    const t = tarea({ estado: 'interrumpida', sesion: 's-' + n, ...x });
    entregar(t, 'ya inició sesión');
    planificar();
    await asentar();
    assert.deepEqual([t.estado, d.procs.length], ['interrumpida', 0]);
    assert.match(t.bandeja![0]!.s, /ya inició/);
  }
  const t = tarea({ estado: 'interrumpida', sesion: 's-f', mensaje: 'PEDIDO', error: 'sin red' });
  entregar(t, 'ya inició sesión');
  planificar();
  await asentar();
  assert.match(procDe(t).entrada, /PEDIDO[\s\S]*ya inició sesión/);
});
test('dos permisos aprobados antes de arrancar valen los dos', async () => {
  S.config.maxPar = 1;
  const ocupa = tarea({ estado: 'encola', colaT: 0 }),
    t = tarea({ estado: 'esperando', sesion: 's' }),
    a = permisoDe(t);
  S.esc.push({ ...S.esc[0]!, id: 'otro', items: [{ tool: 'Bash', input: { command: 'npm run raro' } }] } as Escalacion);
  await plan([a, { tipo: 'permiso', consulta: 'otro', aprobar: true } as Recibida]);
  await termina(procDe(ocupa));
  assert.match(procDe(t).args.join(' '), /npm publish[\s\S]*npm run raro/);
});
test('un permiso aprobado durante un turno que falla no queda suelto para otro pedido', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's', bandeja: [{ k: 'msg', s: 'novedad', t: 1 }] }),
    aprobar = permisoDe(t);
  planificar();
  await asentar();
  const p = procDe(t);
  linea(p, { type: 'system', subtype: 'init' });
  await plan([aprobar]);
  p.ev('close', 1);
  await plan([mensaje(t, 'seguí con otra cosa')]);
  assert.notEqual(procDe(t), p);
  assert.equal(permitido(t), false);
});
test('cerrar la app antes de la sesión, mientras se lee un artifact, tampoco pierde el mensaje', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's' });
  await plan([mensaje(t, 'importante')]);
  t.estado = 'esperando'; // lo que hace leer_artifact
  procs.clear();
  retomarTareas();
  assert.deepEqual([t.estado, t.mensaje, t.sinLeer], ['interrumpida', 'importante', undefined]);
});
test('escribir otra cosa después de cancelar el cierre también lo apaga', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's', mensaje: 'commit, push y PR', cierre: true });
  await plan([mensaje(t, 'mejor no')]);
  assert.equal(t.cierre, false);
});
/** Una tarea trabajando a la que la persona le aprueba un permiso que había pedido antes. */
async function apruebaMientrasTrabaja() {
  const t = tarea({ estado: 'esperando', sesion: 's-' + n, bandeja: [{ k: 'msg', s: 'novedad', t: 1 }] }),
    aprobar = permisoDe(t);
  planificar();
  await asentar();
  const p = procDe(t);
  for (const o of [init, { type: 'assistant', message: { content: [] } }]) linea(p, o);
  await new Promise(r => setTimeout(r, SESION_GRACIA + 50));
  await plan([aprobar]);
  return { t, p };
}
/** Retoma la tarea y comprueba que el aviso llega en ese turno, con el permiso, y que no vale en ninguno más. */
async function avisoConPermiso(t: Tarea) {
  await plan([iniciar(t)]);
  const q = procDe(t);
  assert.match(q.entrada, /^Seguí con la tarea donde quedaste\.[\s\S]*aprobó estas acciones/);
  assert.equal(permitido(t), true);
  await termina(q);
  assert.deepEqual([procDe(t), t.estado], [q, 'revisar'], 'no hace falta otro turno');
  await plan([mensaje(t, 'otra cosa')]);
  assert.equal(permitido(t), false);
}
test('un permiso aprobado durante un turno vale al reabrir la app junto con su aviso, y solo en ese turno', async () => {
  const { t } = await apruebaMientrasTrabaja();
  await reabrir();
  await avisoConPermiso(S.tareas.find(x => x.id === t.id)!);
});
test('si el turno falla después de aprobar un permiso, el aviso llega con el permiso y no hay que pedirlo de nuevo', async () => {
  const { t, p } = await apruebaMientrasTrabaja();
  p.ev('close', 1);
  await avisoConPermiso(t);
});
test('detener el turno cancela también el permiso que se aprobó mientras tanto, con su aviso', async () => {
  const { t, p } = await apruebaMientrasTrabaja();
  detener(t);
  p.ev('close', 1);
  await plan([iniciar(t)]);
  await termina(procDe(t));
  assert.deepEqual([t.estado, permitido(t), t.bandeja], ['revisar', false, []]);
  assert.doesNotMatch(procDe(t).entrada, /aprobó/);
});
test('un permiso suelto que dejó guardado una versión anterior no vale al reabrir', async () => {
  const t = tarea({ estado: 'curso', sesion: 's', permisosTurno: ['Bash(npm publish)'] });
  retomarTareas();
  await plan([iniciar(t)]);
  assert.equal(permitido(t), false);
});
for (const antes of ['falla', 'falla y la detiene mientras prepara'])
  test(`un mensaje de la persona cancela lo que había aprobado antes: ${antes}`, async () => {
    const { t, p } = await apruebaMientrasTrabaja();
    p.ev('close', 1);
    await asentar();
    if (antes !== 'falla') {
      encolar(t);
      const seguir = await preparando(t);
      assert.equal(detener(t), true);
      await seguir();
      assert.deepEqual([t.estado, t.sinLeer], ['interrumpida', undefined]);
    }
    await plan([mensaje(t, 'mejor no publiques')]);
    for (let i = 0; i < 2; i++) {
      assert.match(procDe(t).entrada, /^mejor no publiques/);
      assert.deepEqual([permitido(t), /aprobó/.test(procDe(t).entrada)], [false, false]);
      if (!i) await termina(procDe(t));
    }
  });
test('un mensaje de la persona cancela también el permiso de un turno que se cortó después de recibir el aviso', async () => {
  const id = tarea({ estado: 'esperando', sesion: 's' }).id;
  await plan([permisoDe(S.tareas[0]!)]);
  d.guardaSesion(d.procs[0]!);
  await reabrir();
  const t = S.tareas.find(x => x.id === id)!;
  await plan([mensaje(t, 'otra cosa')]);
  assert.match(procDe(t).entrada, /^otra cosa/);
  assert.equal(permitido(t), false);
});
test('sacar de la cola un aviso con permiso y escribir otra cosa no lo trae de vuelta en las novedades', async () => {
  const { t, p } = await apruebaMientrasTrabaja();
  S.config.maxPar = 1;
  tarea({ estado: 'encola', colaT: 0, prio: 'alta' });
  await termina(p);
  assert.deepEqual([t.estado, /aprobó/.test(t.mensaje || '')], ['encola', true]);
  t.estado = 'interrumpida';
  S.config.maxPar = 0;
  await plan([mensaje(t, 'mejor no')]);
  await termina(procDe(t));
  assert.deepEqual([t.estado, permitido(t), /aprobó/.test(procDe(t).entrada)], ['revisar', false, false]);
});
test('un comando como /code-review se reconoce en la sesión, aunque claude lo guarde transformado', async () => {
  for (const enCola of [false, true]) {
    const t = tarea({ estado: 'interrumpida', sesion: 's-' + enCola });
    await plan([mensaje(t, '/code-review high')]);
    const p = procDe(t);
    d.guardaSesion(p, { enCola });
    p.ev('close', 1);
    await plan([iniciar(t)]);
    assert.notEqual(procDe(t), p);
    assert.equal(veces(procDe(t).entrada, '/code-review'), enCola ? 1 : 0, enCola ? 'entró a la cola, pero no quedó guardado' : 'llegó');
  }
});
test('un mensaje igual a uno que el agente acaba de recibir no se da por recibido', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's' });
  await plan([mensaje(t, 'dale')]);
  d.guardaSesion(procDe(t));
  await termina(procDe(t));
  await plan([mensaje(t, 'dale')]);
  procDe(t).ev('close', 1);
  await plan([iniciar(t)]);
  assert.equal(d.procs.length, 3);
  assert.match(procDe(t).entrada, /^dale/);
});
test('si no se puede mirar la sesión, el mensaje queda en duda: ni se repite ni se pierde', async () => {
  const casa = '//wsl.localhost/Ubuntu/home/ana',
    anda = { Ubuntu: { claude: '/usr/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa } };
  S.proyectos[0]!.entorno = 'wsl:Ubuntu';
  for (const falla of ['no contesta', 'no se ve la carpeta']) {
    d.hay(anda);
    detectados.clear();
    const t = tarea({ estado: 'encola' });
    planificar();
    await asentar();
    const p = procDe(t),
      sid = t.sesion!,
      f = `${casa}/.claude/projects/C--demo/${sid}.jsonl`;
    d.guardaSesion(p, { casa });
    const guardada = d.F[f]!;
    delete d.F[f];
    if (falla === 'no contesta') (d.hay({}), detectados.clear());
    p.ev('close', 1);
    await plan([iniciar(t)]);
    assert.deepEqual([t.estado, d.procs.at(-1) === p, !!t.dudoso], ['interrumpida', true, true], falla);
    assert.match(t.error!, /No pude mirar en la sesión/);
    d.hay(anda);
    d.F[f] = guardada;
    await plan([iniciar(t)]);
    assert.deepEqual([t.sesion, procDe(t).args.includes('--resume'), t.dudoso], [sid, true, undefined], falla);
    delete d.F[f];
  }
});
test('una tarea nueva en duda arranca en el entorno nuevo del proyecto si el de antes ya no está', async () => {
  d.hay({ Ubuntu: { claude: '/usr/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa: '//wsl.localhost/Ubuntu/home/ana' } });
  detectados.clear();
  S.proyectos[0]!.entorno = 'wsl:Ubuntu';
  const t = tarea({ estado: 'encola' });
  planificar();
  await asentar();
  d.hay({});
  detectados.clear();
  procDe(t).ev('close', 1);
  await plan([iniciar(t)]);
  assert.deepEqual([t.estado, d.procs.length], ['interrumpida', 1], 'sigue en esa distro: no se sabe');
  S.proyectos[0]!.entorno = 'windows';
  await plan([iniciar(t)]);
  assert.deepEqual([t.estado, t.entorno, t.dudoso, d.procs.length], ['curso', 'windows', undefined, 2]);
  assert.match(procDe(t).entrada, /pedido original/);
});
test('si no se pudo medir la sesión antes de mandar, un mensaje igual y viejo no cuenta como recibido', async () => {
  const casa = '//wsl.localhost/Ubuntu/home/ana',
    anda = { Ubuntu: { claude: '/usr/bin/claude', git: '/usr/bin/git', home: '/home/ana', casa } };
  d.hay(anda);
  detectados.clear();
  S.proyectos[0]!.entorno = 'wsl:Ubuntu';
  const t = tarea({ estado: 'interrumpida', sesion: 's', entorno: 'wsl:Ubuntu' });
  await plan([mensaje(t, 'dale')]);
  d.guardaSesion(procDe(t), { casa });
  await termina(procDe(t));
  d.hay({});
  detectados.clear();
  await plan([mensaje(t, 'dale')]);
  await reabrir();
  d.hay(anda);
  detectados.clear();
  const u = S.tareas.find(x => x.id === t.id)!;
  await plan([iniciar(u)]);
  assert.equal(d.procs.length, 3);
  assert.match(procDe(u).entrada, /^dale/);
});
test('detener mientras prepara y reanudar conserva el permiso junto con su aviso', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's' }),
    aprobar = permisoDe(t);
  let seguir = () => {};
  d.frenarLectura(new Promise<void>(r => (seguir = r)));
  await plan([aprobar]);
  assert.equal(detener(t), true);
  seguir();
  await asentar();
  assert.equal(d.procs.length, 0);
  await plan([iniciar(t)]);
  assert.match(procDe(t).entrada, /aprobó estas acciones/);
  assert.equal(permitido(t), true);
});
test('detener y escribir enseguida no repite las novedades que ya habían llegado', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's', bandeja: [{ k: 'msg', s: 'NOVEDAD', t: 1 }] });
  planificar();
  await asentar();
  d.guardaSesion(procDe(t));
  detener(t);
  procDe(t).ev('close', 1);
  // Sin esperar a que termine de mirar la sesión.
  await plan([mensaje(t, 'otra')]);
  assert.match(procDe(t).entrada, /^otra/);
  await termina(procDe(t));
  assert.deepEqual([d.procs.length, t.estado, t.bandeja], [2, 'revisar', []]);
});
test('detener y escribir después de que se sabe que llegaron tampoco repite las novedades', async () => {
  const t = tarea({ estado: 'esperando', sesion: 's', bandeja: [{ k: 'msg', s: 'NOVEDAD', t: 1 }] });
  planificar();
  await asentar();
  d.guardaSesion(procDe(t));
  detener(t);
  procDe(t).ev('close', 1);
  await asentar();
  assert.deepEqual([t.dudoso, t.novedades, t.mensaje], [undefined, undefined, null]);
});
test('lo que se escribe mientras mira la sesión no se toma por lo que ya había llegado', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's' });
  await plan([mensaje(t, 'sí')]);
  d.guardaSesion(procDe(t));
  detener(t);
  procDe(t).ev('close', 1);
  await plan([mensaje(t, 'sí')]);
  assert.equal(d.procs.length, 2);
  assert.match(procDe(t).entrada, /^sí/);
});
test('un turno que se corta apenas contesta no da por recibido lo del siguiente', async () => {
  const t = tarea({ estado: 'interrumpida', sesion: 's' });
  await plan([mensaje(t, 'uno')]);
  linea(procDe(t), { type: 'assistant', message: { content: [] } });
  procDe(t).ev('close', 1);
  await plan([mensaje(t, 'dos')]);
  await new Promise(r => setTimeout(r, SESION_GRACIA + 50));
  assert.match(t.sinLeer!.mensaje!, /dos/);
});
