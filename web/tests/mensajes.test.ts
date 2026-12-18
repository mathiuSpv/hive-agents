// Los mensajes del Orquestador a una tarea que todavía no arrancó, que espera en la cola o que quedó interrumpida.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import type { Recibida } from '../src/dominio/acciones.ts';
import { base, ponerEstado, ponerHome, procs, S } from '../src/dominio/estado.ts';
import { snapshot } from '../src/dominio/prompts.ts';
import type { Escalacion, Estado, Tarea } from '../src/dominio/tipos.ts';
import { entregar, retomarTareas } from '../src/dominio/tareas.ts';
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
test('si el proceso se corta antes de abrir la sesión, el mensaje le llega al reanudarla', async () => {
  for (const corte of ['cae', 'detenida'])
    for (const sesion of [undefined, 's-vieja']) {
      const t = tarea({ estado: 'interrumpida', sesion });
      await plan([mensaje(t, 'importante'), iniciar(t)]);
      const p = procDe(t);
      if (corte === 'detenida') assert.equal(detener(t), true);
      p.ev('close', 1);
      await asentar();
      assert.equal(t.estado, 'interrumpida');
      await plan([iniciar(t)]);
      const q = d.procs.at(-1)!;
      assert.notEqual(q, p);
      assert.match(q.entrada, /importante/, `${corte}, ${sesion}`);
      assert.equal(q.args.includes('--resume'), !!sesion, `${corte}, ${sesion}`);
    }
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
test('cerrar la app antes de que claude abra la sesión no pierde el mensaje ni deja una sesión que no existe', async () => {
  for (const sesion of [undefined, 's-vieja'])
    for (const abrio of [false, true]) {
      const id = tarea({ estado: 'interrumpida', sesion }).id;
      await plan([mensaje({ id }, 'importante'), iniciar({ id })]);
      if (abrio) linea(d.procs.at(-1)!, { type: 'system', subtype: 'init' });
      await guardarPendiente();
      procs.clear();
      ponerEstado((await leerEstado()).datos as Estado);
      retomarTareas();
      const t = S.tareas.find(x => x.id === id)!;
      assert.deepEqual([t.estado, !!t.sesion, t.sinLeer], ['interrumpida', abrio || !!sesion, undefined]);
      // Lo nuevo se suma: nadie canceló lo anterior.
      await plan([mensaje(t, 'y esto'), iniciar(t)]);
      const s = d.procs.at(-1)!;
      assert.match(s.entrada, /y esto/);
      assert.equal(s.entrada.includes('importante'), !abrio, `${sesion}, ${abrio}`);
      assert.equal(s.args.includes('--resume'), abrio || !!sesion);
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
