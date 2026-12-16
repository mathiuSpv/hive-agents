import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';
import { base, home, ponerEstado, ponerHome, procs, S } from '../src/dominio/estado.ts';
import type { Estado, Tarea } from '../src/dominio/tipos.ts';
import { conectar } from '../src/puente/escritorio.ts';
import { anotarLinea } from '../src/puente/persistencia.ts';
import { detener, quitarTarea } from '../src/servicios/agentes.ts';
import '../src/servicios/arranque.ts';
import { guardar, guardarPendiente } from '../src/servicios/guardado.ts';
import { orq, pedirAlOrquestador } from '../src/servicios/orquestador.ts';
import { planificar } from '../src/servicios/planificador.ts';
import { escritorioFalso, type ProcFalso } from './escritorio-falso.ts';

let d: ReturnType<typeof escritorioFalso>;
let n = 0;
/** Deja correr las promesas pendientes; el puente falso no usa timers. */
const asentar = () => new Promise<void>(r => setTimeout(r, 5));
const tarea = (x: Partial<Tarea> = {}): Tarea => {
  const t: Tarea = {
    id: `t${++n}-0000`,
    nombre: 'Agent-' + String(n).padStart(3, 'A'),
    titulo: 'tarea ' + n,
    detalle: 'hacer',
    proyectoId: 'p',
    rol: 'general',
    estado: 'encola',
    creada: n,
    act: n,
    colaT: n,
    ...x
  };
  S.tareas.push(t);
  return t;
};
const linea = (p: ProcFalso, o: object) => p.ev('stdout', JSON.stringify(o) + '\n');
const bloque = (k: string, o: object) => '```' + k + '\n' + JSON.stringify(o) + '\n```';
/** El agente termina su turno con ese texto y el proceso se cierra. */
async function termina(p: ProcFalso, result: string, x: object = {}) {
  linea(p, { type: 'system', subtype: 'init' });
  linea(p, { type: 'result', result, ...x });
  p.ev('close', 0);
  await asentar();
}
const procDe = (t: Tarea) => d.procs.filter(p => p.args.includes(t.sesion || '-')).at(-1)!;

beforeEach(async () => {
  d = escritorioFalso();
  await conectar();
  procs.clear();
  orq.ocupado = false;
  ponerHome('C:\\Users\\x');
  const e: Estado = { ...base(), proyectos: [{ id: 'p', nombre: 'demo', path: 'C:\\demo' }] };
  ponerEstado({ ...e, config: { ...e.config, comite: false, autoChad: false, panel: false } });
});

test('la cola respeta la prioridad, el orden de llegada y el máximo en paralelo', async () => {
  S.config.maxPar = 2;
  const baja = tarea({ prio: 'baja' }),
    normal = tarea(),
    alta = tarea({ prio: 'alta' });
  planificar();
  await asentar();
  assert.deepEqual(
    [alta, normal, baja].map(t => [t.estado, t.frena]),
    [
      ['curso', undefined],
      ['curso', undefined],
      ['encola', 'max']
    ]
  );
  await termina(procDe(alta), 'Listo.');
  assert.equal(baja.estado, 'curso');
  assert.equal(baja.frena, undefined);
});
test('con mucho uso del plan solo arranca lo prioritario', async () => {
  S.uso = { h5: 0.8, d7: 0.1 };
  const baja = tarea({ prio: 'baja' }),
    normal = tarea();
  planificar();
  await asentar();
  assert.deepEqual([baja.estado, baja.frena, normal.estado], ['encola', 'uso', 'curso']);
  S.uso = { h5: 0.1, d7: 0.95 };
  const otra = tarea(),
    alta = tarea({ prio: 'alta' });
  planificar();
  await asentar();
  assert.deepEqual([otra.frena, alta.estado], ['uso', 'curso']);
});
test('un turno terminado queda para revisar y avisa', async () => {
  const t = tarea();
  planificar();
  await asentar();
  const p = procDe(t);
  assert.match(p.entrada, /Tarea: tarea/);
  await termina(p, 'Quedó hecho. ' + bloque('siguiente', { texto: 'Commiteá' }));
  assert.deepEqual([t.estado, t.final, t.sugerencia, t.turnos], ['revisar', 'Quedó hecho.', 'Commiteá', 1]);
  assert.deepEqual(d.avisos, ['Terminó su turno: ' + t.titulo]);
});
test('una herramienta denegada abre un permiso; un bloque escalar, una consulta', async () => {
  const a = tarea(),
    b = tarea();
  planificar();
  await asentar();
  const pa = procDe(a);
  linea(pa, { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'u1', name: 'Bash', input: { command: 'git push' } }] } });
  linea(pa, { type: 'system', subtype: 'permission_denied', tool_use_id: 'u1', tool_name: 'Bash' });
  await termina(pa, 'No pude.');
  await termina(procDe(b), bloque('escalar', { pregunta: '¿A o B?', opciones: ['A', 'B'], categoria: 'datos' }));
  assert.deepEqual([a.estado, b.estado], ['esperando', 'esperando']);
  const [x, y] = S.esc;
  assert.ok(x?.tipo === 'permiso' && y?.tipo === 'consulta');
  assert.deepEqual(x.items, [{ tool: 'Bash', input: { command: 'git push' } }]);
  assert.deepEqual([x.nivel, y.nivel, y.critica], ['vos', 'vos', 'Borrar o modificar datos']);
});
test('el equipo: el responsable espera, recibe lo que terminó su gente y sigue', async () => {
  const j = tarea();
  planificar();
  await asentar();
  await termina(procDe(j), bloque('equipo', { sumar: [{ titulo: 'parte 1', detalle: 'x' }] }));
  const h = S.tareas.find(t => t.jefeId === j.id)!;
  assert.deepEqual([j.estado, h.estado], ['esperando', 'curso']);
  await termina(procDe(h), 'Parte lista.');
  assert.deepEqual([h.estado, j.estado], ['revisar', 'curso']);
  assert.match(procDe(j).entrada, /Novedades:[\s\S]*Parte lista\./);
});
test('un proceso que se cae o que se detiene queda interrumpido, con su motivo', async () => {
  const a = tarea(),
    b = tarea();
  planificar();
  await asentar();
  const pa = procDe(a);
  pa.ev('stderr', 'sin red');
  pa.ev('close', 1);
  assert.deepEqual([a.estado, a.error, a.sesion], ['interrumpida', 'sin red', null]);
  const pb = procDe(b);
  assert.equal(detener(b), true);
  assert.equal(pb.muertes, 1);
  pb.ev('close', 1);
  assert.deepEqual([b.estado, b.error], ['interrumpida', null]);
  assert.equal(detener(b), false);
});
test('el Orquestador atiende un turno por vez y después junta lo que quedó en cola', async () => {
  pedirAlOrquestador('uno');
  pedirAlOrquestador('dos');
  pedirAlOrquestador('tres');
  assert.equal(d.procs.length, 1);
  assert.equal(S.orqHist!.filter(m => m.cola).length, 2);
  await termina(d.procs[0]!, '{"respuesta":"ok","acciones":[]}');
  await new Promise(r => setTimeout(r, 70));
  assert.equal(d.procs.length, 2);
  assert.match(d.procs[1]!.entrada, /varios mensajes seguidos[\s\S]*1\. dos\n2\. tres/);
  assert.deepEqual(
    S.orqHist!.map(m => [m.rol, m.texto]),
    [
      ['vos', 'uno'],
      ['vos', 'dos'],
      ['vos', 'tres'],
      ['orq', 'ok']
    ]
  );
  await termina(d.procs[1]!, 'listo');
  assert.equal(home, 'C:\\Users\\x');
});
test('el plan del Orquestador crea la tarea y la arranca', async () => {
  S.config.orqConfirma = false;
  pedirAlOrquestador('armá algo');
  await termina(
    d.procs[0]!,
    JSON.stringify({
      respuesta: 'va',
      acciones: [{ tipo: 'crear_tarea', proyecto: 'demo', titulo: 'nueva', detalle: 'x', rol: 'general', iniciar: true }, { tipo: 'inventada' }]
    })
  );
  const t = S.tareas[0]!;
  assert.deepEqual([t.titulo, t.estado, t.origen], ['nueva', 'curso', 'orquestador']);
  assert.deepEqual(S.orqHist!.at(-1)!.resultados, ['ok', 'Acción desconocida.']);
});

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
test('si se la quita, se la saca de la cola o se la detiene mientras prepara el arranque, no arranca', async () => {
  for (const [corta, estado] of [
    [(t: Tarea) => quitarTarea(t.id), 'encola'],
    [(t: Tarea) => void (t.estado = 'nueva'), 'nueva'],
    [(t: Tarea) => assert.equal(detener(t), true), 'interrumpida']
  ] as const) {
    const t = tarea(),
      seguir = await preparando(t);
    corta(t);
    await seguir();
    assert.equal(d.procs.length, 0);
    assert.deepEqual([t.estado, t.sesion, procs.has(t.id)], [estado, undefined, false]);
    S.tareas = [];
  }
});
test('si vuelve a la cola con otro mensaje mientras prepara, arranca una vez y con ese mensaje', async () => {
  const t = tarea({ sesion: 's1', mensaje: 'primero' }),
    seguir = await preparando(t);
  t.estado = 'interrumpida';
  t.mensaje = 'segundo';
  t.estado = 'encola';
  await seguir();
  assert.equal(d.procs.length, 1);
  assert.match(procDe(t).entrada, /segundo/);
  assert.deepEqual([t.estado, t.mensaje], ['curso', null]);
});
test('lo que queda sin guardar se escribe antes de salir; sin nada pendiente no toca el estado', async () => {
  await guardarPendiente();
  d.llamadas.length = 0;
  await guardarPendiente();
  assert.deepEqual(d.llamadas, []);
  const t = tarea({ estado: 'nueva' });
  guardar();
  anotarLinea(t.id, 'última');
  await guardarPendiente();
  assert.equal(JSON.parse(d.F['~/.gestos/state.json']!).tareas[0].id, t.id);
  assert.equal(d.F[`~/.gestos/logs/${t.id}.jsonl`], 'última\n');
});
