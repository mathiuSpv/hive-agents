// Turnos de los agentes: arranque, eventos, cierre del turno y vigilancia de los trabados.
import { emitir } from '../base/bus.ts';
import { isRes, bloquesMsg } from '../base/eventos.ts';
import { uid, lista } from '../base/texto.ts';
import { bloques, sacarEsc, sinBloques, sugDe } from '../dominio/bloques.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { VIG } from '../dominio/constantes.ts';
import { escDeJefe, motivoCritica } from '../dominio/escalaciones.ts';
import { entDe, lugarDe } from '../dominio/entornos.ts';
import { S, permBase, procs } from '../dominio/estado.ts';
import { cat, descItem, entradas, resTool } from '../dominio/eventos.ts';
import { usaComite } from '../dominio/limites.ts';
import { abrirTurno, aPrevia, cancelar, enVuelta, loopVivo, pausar, recibido } from '../dominio/loop.ts';
import { SIG_EMP, notaEquipo, notaIntegrar, notaLoop, notaPaso, notaSes, notaVuelta, promptTarea, sisEmp } from '../dominio/prompts.ts';
import { publica, reglasPublicar } from '../dominio/publicar.ts';
import { aBandeja, agente, cancelarPermisos, descendientes, devolver, equipoDe, crearHijo, entregar, equipoActual, hijos, jefeActivo, jefeDe, linaje, loopDe, pasoDe, porNombre, proy, soltarPermisos, tarea } from '../dominio/tareas.ts';
import { args, esNativa, fallaPorPermiso, liberarSesion, SESION_GRACIA } from '../puente/claude.ts';
import { agenteDe, avisarFaltantes, finDeSesion, resolverDudoso } from './entornos.ts';
import type { Evento } from '../base/eventos.ts';
import type { Consulta, Contexto, Item, Permiso, Proyecto, Tarea } from '../dominio/tipos.ts';
import type { FinClaude } from '../puente/claude.ts';
import { abrirArchivos, dirsAdjuntos } from './archivos.ts';
import { leerArtifacts } from './artifacts.ts';
import { avisar } from './avisos.ts';
import { faltaDe, marcarHecha, pendGit } from './cierre.ts';
import { correr } from './claude.ts';
import { comite, revisarOChad } from './comite.ts';
import { anotarBase } from './revisores.ts';
import { aCritica, nuevaEsc, responderEsc, subirEsc } from './consultas.ts';
import { detuvoPaso, fallarPaso, terminarPaso } from './flujos.ts';
import { guardar, guardarPendiente, marca, push } from './guardado.ts';
import { notaRelacionadas } from './historial.ts';
import { mcpEmp } from './mcp.ts';
import { limpiarPw, pedirLogin, prepSesiones } from './sesiones.ts';
import { cerrarVuelta, quedaPendiente } from './vueltas.ts';
import { crearWt, nombreWt } from './worktree.ts';

/** Lo que se va juntando mientras un agente trabaja. */
interface Turno extends Contexto {
  den: Item[];
  /** Claude llegó a arrancar. */
  init?: boolean;
  /** Lo que hizo después del primer bloqueo, sin contar lecturas ni lo que también se bloqueó. */
  siguio: Set<string>;
  final: string | null;
  err?: boolean;
  t0: number;
  /** Última señal de vida y hora del result, si ya llegó. */
  ult: number;
  res?: number | null;
  /** Últimas herramientas usadas, para detectar repeticiones. */
  sigs: string[];
  avisoLargo?: boolean;
  /** Ya contestó: en un momento se da por recibido lo que se mandó. */
  leido?: ReturnType<typeof setTimeout>;
}
const turnos = new Map<string, Turno>();
const EDITAN = ['Edit', 'Write', 'NotebookEdit'];
/** Trabaja sin que nadie mire entre un turno y otro: lo que publica se bloquea. */
const sinPublicar = (t: Tarea) => !!loopDe(t) || !!pasoDe(t);
export function vigilar() {
  if (S.config.vigilar === false) return;
  const now = Date.now();
  for (const [id, c] of turnos) {
    const t = tarea(id),
      pr = procs.get(id);
    if (!t || !pr || c.res) continue;
    const last = c.sigs.slice(-15),
      rep = last.length >= 8 ? Math.max(...last.map(x => last.filter(y => y === x).length)) : 0;
    let mot = null;
    if (now - c.ult > VIG.quieto) mot = `no dio señales en ${Math.round((now - c.ult) / 60000)} min`;
    else if (rep >= VIG.rep)
      mot = `repite la misma acción (${rep} de sus últimas ${last.length}): ${last.find(x => last.filter(y => y === x).length === rep)}`;
    else if (now - c.t0 > VIG.largo && !c.avisoLargo) {
      c.avisoLargo = true;
      chatSis(
        `**${agente(t)}** lleva ${Math.round((now - c.t0) / 60000)} min en un solo turno ("${t.titulo}"). Sigue avanzando; si querés lo freno.`
      );
      emitir('todo');
      continue;
    }
    if (mot) {
      t._trabada = mot;
      pr.kill().catch(() => {});
    }
  }
}
/** La carpeta del proyecto no es un repo (suele tener varios adentro): arranca ahí y el agente crea su worktree en el repo que toque. */
function sinRepo(t: Tarea, p: Proyecto) {
  t.usarWt = false;
  t.wtAgente = nombreWt(t).rama;
  const aviso = `${p.nombre} no es un repo de git: arrancó sin worktree, en la carpeta del proyecto, y le pedí que cree el suyo en el repo que toque.`;
  marca(t, 'sis', aviso);
  feed(t, 'al', aviso);
}
/** Prepara el arranque (worktree, sesiones de navegador, MCP) y lanza claude. Mientras prepara, procs tiene null. */
export async function iniciar(t: Tarea) {
  procs.set(t.id, null);
  const falla = await resolverDudoso(t);
  if (falla) {
    // Mandarlo igual podría repetirlo, y darlo por recibido, perderlo.
    procs.delete(t.id);
    if (t.estado === 'encola') {
      t.estado = 'interrumpida';
      t.error = 'No pude mirar en la sesión de Claude si le había llegado lo último que se le mandó: ' + falla;
      pausar(t, 'No pude arrancar la vuelta.');
      if (pasoDe(t)) fallarPaso(t, t.error);
    }
    guardar();
    emitir('todo');
    emitir('planificar');
    return;
  }
  const { mensaje, detalle } = t;
  const p = proy(t.proyectoId);
  // Cada vuelta de un loop empieza en una sesión nueva. La de la anterior queda en la tarea hasta que arranca.
  const l = loopVivo(t),
    paso = pasoDe(t),
    nueva = !t.sesion || (!!l && !enVuelta(l)),
    ent = (t.entorno = entDe(t));
  avisarFaltantes(ent);
  await liberarSesion(t.sesion);
  // Antes de que el agente pueda tocar nada: el comité lee de ese commit los revisores del proyecto.
  await anotarBase(t);
  try {
    if (nueva && t.usarWt && !t.worktree) await crearWt(t, p).catch(e => (/not a git repository/i.test((e as Error).message) ? sinRepo(t, p) : Promise.reject(e)));
  } catch (e) {
    procs.delete(t.id);
    t.estado = 'interrumpida';
    t.error = 'No pude crear el worktree: ' + (e as Error).message;
    pausar(t, 'No pude arrancar la vuelta.');
    guardar();
    emitir('todo');
    return;
  }
  limpiarPw();
  // Si el agente del rol no está donde trabaja (un worktree de otra rama, un plugin que sacaron), claude no arrancaría.
  const agente = await agenteDe(t, p, ent);
  const ses = await prepSesiones(t, ent).catch(() => []);
  const sm = ses.find(x => x.slug === t.cuenta) || ses.find(x => x.slug === S.config.cuentaDef) || ses[0];
  const mcp = await mcpEmp(p, ent, t, sm).catch(() => null);
  const pedidoVis = nueva ? promptTarea(t, p) + (l ? notaLoop(l, mensaje) : t.flujo ? notaIntegrar(t.flujo, mensaje) : '') : mensaje || 'Seguí con la tarea donde quedaste.',
    prompt = pedidoVis + notaSes(ses, sm),
    // Lo que hicieron los demás pasos ya va en el pedido.
    rel = nueva ? await notaRelacionadas(t, paso ? [jefeDe(t)!, ...hijos(jefeDe(t)!)] : t.flujo ? [t, ...hijos(t)] : equipoDe(t)) : '';
  const dirs = await dirsAdjuntos(prompt, lugarDe(t));
  const sesion = nueva ? uid() : t.sesion!,
    texto = prompt + rel + notaEquipo(t) + '\n\n' + (l ? notaVuelta() : paso ? notaPaso(paso) : SIG_EMP),
    // Sin poder medirla no se va a reconocer nada: en la duda se repite, no se pierde.
    desde = nueva ? 0 : await finDeSesion(t).catch(() => Number.MAX_SAFE_INTEGER);
  // Queda en el disco antes de mandarlo: si la app se corta, al volver se sabe qué buscar y en qué sesión.
  t.sinLeer = { nueva, mensaje, permisosTurno: t.permisosTurno, novedades: t.novedades, buscar: { sesion, texto, desde }, largo: detalle.length, ...(l?.escrito && { escrito: l.escrito }) };
  guardar();
  await guardarPendiente();
  // Mientras preparaba pudieron quitarla, sacarla de la cola, detenerla o sumarle un mensaje.
  if (!S.tareas.includes(t) || t.estado !== 'encola' || t.mensaje !== mensaje || t.detalle !== detalle) {
    procs.delete(t.id);
    delete t.sinLeer;
    guardar();
    emitir('tablero');
    emitir('planificar');
    return;
  }
  t.sesion = sesion;
  marca(t, 'yo', pedidoVis);
  feed(t, 'on', nueva ? 'Empezó a trabajar.' : mensaje ? 'Retomó con tu mensaje.' : 'Retomó la tarea.');
  const delTurno = t.permisosTurno || [],
    deLoop = l ? abrirTurno(l, delTurno) : loopDe(t)?.permisos || [];
  const exactos = [...new Set([...delTurno, ...deLoop])];
  t.permisosTurno = [];
  delete t.novedades;
  t.mensaje = null;
  t.sugerencia = null;
  delete t._recien;
  t.estado = 'curso';
  t.error = null;
  t.act = Date.now();
  const ctx: Turno = { tools: {}, by: {}, den: [], siguio: new Set(), final: null, t0: Date.now(), ult: Date.now(), sigs: [] };
  turnos.set(t.id, ctx);
  try {
    procs.set(
      t.id,
      correr({
        lugar: lugarDe(t),
        a: args({
          nueva,
          sesion,
          modelo: t.modelo || S.config.mEmp,
          agente,
          sistema: sisEmp(t),
          nombre: `${t.nombre ? t.nombre + ': ' : ''}${t.ticket ? '#' + t.ticket + ' ' : ''}${t.titulo}`.slice(0, 60),
          modo: S.config.modo,
          permisos: permBase(),
          exactos,
          denegar: [...(paso && !paso.escribe ? EDITAN : []), ...(sinPublicar(t) ? reglasPublicar(ent) : [])],
          mcp,
          dirs
        }),
        prompt: texto,
        log: t.id,
        onEvent: o => evEmp(t, o, ctx),
        onFin: r => finEmp(t, ctx, r)
      })
    );
  } catch (e) {
    finEmp(t, ctx, { code: -1, err: (e as Error).message, suelto: false });
  }
  guardar();
  emitir('todo');
}
function evEmp(t: Tarea, o: Evento, ctx: Turno) {
  ctx.ult = Date.now();
  if (isRes(o)) ctx.res = ctx.ult;
  else if (o.type !== 'rate_limit_event') ctx.res = null;
  if (o.type === 'assistant')
    for (const b of bloquesMsg(o))
      if (b.type === 'tool_use') {
        ctx.sigs.push(resTool(b));
        if (ctx.sigs.length > 30) ctx.sigs.shift();
        if (ctx.den.length && b.id && !['read', 'search'].includes(cat(b.name))) ctx.siguio.add(b.id);
      }
  if (o.type === 'system' && o.subtype === 'init') {
    ctx.init = true;
    if (o.model) t.modeloReal = o.model;
  }
  // init no alcanza: claude lo manda antes de guardar el mensaje en la sesión, y si se corta ahí lo pierde.
  // Lo que dice un subagente tampoco: un comando que corre en uno se guarda recién cuando termina.
  if (t.sinLeer && o.type === 'assistant' && !o.parent_tool_use_id)
    ctx.leido ??= setTimeout(() => {
      delete t.sinLeer;
      guardar();
    }, SESION_GRACIA);
  if (o.type === 'assistant' && !o.parent_tool_use_id && o.message?.model && o.message.model !== t.modeloReal) {
    t.modeloReal = o.message.model;
    emitir('tarea', t.id);
  }
  for (const e of entradas(o, ctx)) push(t.id, e);
  if (o.type === 'user') emitir('registro', t.id);
  if (isRes(o)) {
    const m = t.met || (t.met = {});
    const u = o.usage || {};
    m.turnos = (m.turnos || 0) + 1;
    m.durMs = (m.durMs || 0) + (o.duration_ms || 0);
    m.tokOut = (m.tokOut || 0) + (u.output_tokens || 0);
    m.tokIn = (m.tokIn || 0) + (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
  }
  if (o.type === 'system' && o.subtype === 'permission_denied') {
    ctx.siguio.delete(o.tool_use_id!);
    const b = ctx.tools[o.tool_use_id!];
    const it: Item = { tool: o.tool_name!, input: b?.input || {} };
    // Estas no se pueden aprobar: preguntarlas no serviría. El agente ya recibió que están bloqueadas.
    if (sinPublicar(t) && publica(it)) feed(t, 'al', `HiveAgents lo bloqueó, en un ${loopDe(t) ? 'loop' : 'workflow'} no se publica: ` + descItem(it));
    else if (pasoDe(t)?.escribe === false && EDITAN.includes(it.tool)) feed(t, 'al', 'HiveAgents lo bloqueó, el paso es de solo lectura: ' + descItem(it));
    else if (!esNativa(it.tool, it.input) && !ctx.den.some(d => descItem(d) === descItem(it))) ctx.den.push(it);
  }
  if (isRes(o)) {
    ctx.final = o.result ?? '';
    ctx.err = !!o.is_error;
  }
  t.act = Date.now();
}
function finEmp(t: Tarea, ctx: Turno, r: FinClaude) {
  procs.delete(t.id);
  turnos.delete(t.id);
  if (!S.tareas.includes(t)) {
    emitir('planificar');
    return;
  }
  clearTimeout(ctx.leido);
  // Si además la detuvieron a mano, manda eso.
  if ((t.loop || t._cerrar) && t._det) delete t._trabada;
  const l = loopVivo(t),
    paso = pasoDe(t),
    // Una vuelta que falla se cierra: lo que le habían escrito va en la que sigue, en una sesión nueva.
    fallo = !l || t._det ? '' : t._trabada ? 'HiveAgents la frenó: ' + t._trabada : ctx.den.length ? '' : ctx.final == null || ctx.err ? errorDe(ctx, r) : '';
  // Si contestó y cerró el turno, aunque sea con un error, lo recibió.
  const empezo = !t.sinLeer?.nueva || !!ctx.leido;
  if (!t.sinLeer || (ctx.final != null && (!ctx.err || ctx.leido))) {
    if (l) recibido(l);
  } else if (!fallo) {
    devolver(t);
    resolverDudoso(t);
  }
  delete t.sinLeer;
  if (t._det) cancelarPermisos(t);
  t.act = Date.now();
  t.turnos = (t.turnos || 0) + 1;
  if (fallo) {
    delete t._trabada;
    marca(t, 'sis', fallo);
    feed(t, 'al', fallo);
    cerrarVuelta(t, { falla: fallo, empezo });
  } else if (t._trabada && paso) {
    const m = 'HiveAgents la frenó: ' + t._trabada;
    delete t._trabada;
    delete t._det;
    marca(t, 'sis', m);
    feed(t, 'al', m);
    fallarPaso(t, m);
  } else if (t._trabada) {
    const m = t._trabada;
    delete t._trabada;
    delete t._det;
    t.estado = 'interrumpida';
    t.error = 'HiveAgents la frenó: ' + m;
    marca(t, 'sis', t.error);
    feed(t, 'al', t.error);
    avisar('Frené a ' + (t.nombre || t.titulo) + ': ' + m);
    chatSis(`Frené a **${agente(t)}** ("${t.titulo}"): ${m}. Decime si la retomo (con alguna indicación) o la cierro.`);
    const j = jefeDe(t);
    if (j) aBandeja(j, 'fin', `${agente(t)} quedó frenada por HiveAgents: ${m}`);
  } else if (t._det) {
    delete t._det;
    t.estado = t._cerrar ? 'hecha' : t._cortado ? 'revisar' : 'interrumpida';
    if (t._cortado) {
      t.mensaje = null;
      delete t.novedades;
    }
    delete t._cortado;
    if (!t._cerrar) detuvoPaso(t);
    aPrevia(t);
    cancelar(t);
    const q = t._cerrar ? 'Cortada: terminó la vuelta.' : 'Detenida por vos.';
    delete t._cerrar;
    marca(t, 'sis', q);
    feed(t, 'wt', q);
    pausar(t, 'La detuviste.');
  } else if (ctx.den.length) {
    t.estado = 'esperando';
    nuevaEsc<Permiso>(t, { tipo: 'permiso', nivel: 'vos', items: ctx.den, texto: ctx.final || '', ...(ctx.siguio.size && { siguio: ctx.siguio.size }) });
    feed(t, 'al', 'Pide permiso para: ' + ctx.den.map(descItem).join('; '));
  } else if (ctx.final == null || ctx.err) {
    t.estado = 'interrumpida';
    t.error = errorDe(ctx, r);
    // Con el permiso guardado, cada reintento se cortaría igual.
    if (!ctx.init && t.permisosTurno?.length && fallaPorPermiso(t.error)) {
      soltarPermisos(t);
      t.error = 'Claude Code no arrancó por el permiso aprobado, así que lo saqué. Podés retomar la tarea sin ese permiso: si lo necesita, lo vuelve a pedir. Detalle: ' + t.error;
    }
    feed(t, 'al', 'Se cortó: ' + t.error);
    const j = jefeDe(t);
    if (paso) fallarPaso(t, t.error);
    else if (j) aBandeja(j, 'fin', `${agente(t)} se cortó ("${t.titulo}"): ${t.error}`);
  } else {
    const fin = ctx.final,
      j = jefeDe(t);
    t.sugerencia = sugDe(fin);
    for (const b of bloques(fin, 'responder')) {
      const x = escDeJefe(t, b.consulta);
      if (x && b.respuesta) responderEsc(x, String(b.respuesta), t.nombre || 'tu responsable');
    }
    for (const b of bloques(fin, 'abrir')) abrirArchivos(lista(b.rutas || b.ruta), t);
    for (const b of bloques(fin, 'subir')) {
      const x = escDeJefe(t, b.consulta);
      if (!x) continue;
      if (b.critica === true) {
        x.trail.push({ nivel: 'jefe', quien: t.nombre, decision: 'escalar', motivo: 'la marcó crítica' });
        aCritica(x, 'marcada por ' + (t.nombre || 'su responsable'));
      } else subirEsc(x, t);
    }
    let nuevos = 0;
    for (const b of bloques(fin, 'equipo')) {
      if (linaje(t).length < 2 && !paso) for (const h of (Array.isArray(b.sumar) ? b.sumar : []).slice(0, 8)) if (crearHijo(t, h)) nuevos++;
      for (const mm of !paso && Array.isArray(b.mensajes) ? b.mensajes : []) {
        const h = porNombre(equipoActual(t), mm.a);
        if (!h || !mm.texto || h.estado === 'hecha') continue;
        const tx = 'Mensaje de ' + (t.nombre || 'tu responsable') + ':\n' + mm.texto;
        entregar(h, tx);
      }
      for (const n of !paso && Array.isArray(b.cerrar) ? b.cerrar : []) {
        const h = porNombre(equipoActual(t), n);
        if (h && !procs.has(h.id) && h.estado !== 'encola') {
          h.estado = 'hecha';
          h.act = Date.now();
          feed(h, 'ok', 'Cerrada por ' + (t.nombre || 'su responsable') + '.');
        }
      }
    }
    const e = sacarEsc(fin),
      activos = hijos(t).some(h => ['curso', 'encola', 'esperando'].includes(h.estado));
    const lg = bloques(fin, 'login')[0],
      af = bloques(fin, 'artifact')[0];
    if (af && (af.links || af.link)) {
      t.estado = 'esperando';
      leerArtifacts(t, lista(af.links || af.link));
      feed(t, 'wt', 'Espera artifacts de claude.ai.');
    } else if (lg && (lg.perfil || lg.cuenta)) {
      t.estado = 'esperando';
      pedirLogin(lg, t);
      feed(t, 'wt', 'Espera que inicies sesión.');
    } else if (e) {
      t.estado = 'esperando';
      const cr = motivoCritica(e);
      if (cr) {
        const x = nuevaEsc<Consulta>(t, { tipo: 'consulta', nivel: 'gestos', ...e });
        aCritica(x, cr);
      } else {
        const vivo = jefeActivo(t);
        nuevaEsc<Consulta>(t, { tipo: 'consulta', nivel: vivo ? 'jefe' : 'vos', con: vivo ? vivo.id : null, ...e });
        if (!vivo) feed(t, 'al', 'Consulta: ' + e.pregunta);
      }
    } else if (activos) {
      t.estado = 'esperando';
      feed(t, 'wt', nuevos ? `Armó su equipo (${nuevos} más); espera resultados.` : 'Espera a su equipo.');
    } else if (l) {
      // Con algo sin resolver o sin leer, la vuelta sigue.
      if (quedaPendiente(t)) t.estado = 'esperando';
      else cerrarVuelta(t, { texto: fin });
    } else if (paso) {
      // Con algo sin leer, el paso sigue.
      if (quedaPendiente(t)) t.estado = 'esperando';
      else if (bloques(fin, 'equipo').some(b => lista(b.sumar).length))
        fallarPaso(t, 'Quiso armar un equipo, y los pasos de un workflow no pueden.', 'Los pasos de un workflow no arman equipos: hacé tu parte vos y cerrá.');
      else terminarPaso(t, fin);
    } else if (!j && usaComite(t)) {
      t.final = sinBloques(fin).slice(0, 3000);
      feed(t, 'ok', sinBloques(fin) || 'Terminó su turno.');
      comite(t);
    } else {
      t.estado = 'revisar';
      if (!j) {
        t.final = sinBloques(fin).slice(0, 3000);
        revisarOChad(t);
      }
      feed(t, 'ok', sinBloques(fin) || 'Terminó su turno.');
      if (j) aBandeja(j, 'fin', `${agente(t)} terminó su turno ("${t.titulo}"):\n${sinBloques(fin).slice(0, 3000)}`);
    }
  }
  if (t.cierre && t.estado === 'revisar') {
    t.cierre = false;
    pendGit(t)
      .then(f => {
        if (t.estado !== 'revisar') return;
        const falta = faltaDe(f);
        if (!falta) {
          marcarHecha(t);
          avisar('Cerrado: ' + t.titulo, t.id);
        } else {
          feed(t, 'al', 'Sigue pendiente. ' + falta);
          avisar(`Sigue pendiente: ${t.titulo}. ${falta}`, t.id);
        }
      })
      .catch(() => {});
  }
  guardar();
  emitir('todo');
  emitir('planificar');
}
const errorDe = (ctx: Turno, r: FinClaude) =>
  (ctx.err && ctx.final) || (r.err || '').trim().slice(-400) || `El proceso terminó con código ${r.code}.`;
export function detener(t?: Tarea | null) {
  if (!t) return false;
  const c = procs.get(t.id);
  if ((c === null || (!c && (loopVivo(t) || pasoDe(t)))) && t.estado === 'encola') {
    t.estado = 'interrumpida';
    detuvoPaso(t);
    cancelar(t);
    pausar(t, 'La detuviste.');
    marca(t, 'sis', 'Detenida por vos.');
    feed(t, 'wt', 'Detenida por vos.');
    guardar();
    emitir('todo');
    return true;
  }
  if (!c) return false;
  t._det = true;
  c.kill().catch(() => {});
  return true;
}
/** Un workflow se lleva sus pasos: sin él no tienen quién los ordene. */
export function quitarTarea(id: string) {
  const t = tarea(id),
    ids = new Set([id, ...(t?.flujo ? descendientes(t).map(h => h.id) : [])]);
  for (const i of ids) {
    procs
      .get(i)
      ?.kill()
      .catch(() => {});
    liberarSesion(tarea(i)?.sesion);
  }
  S.tareas = S.tareas.filter(t => !ids.has(t.id));
  S.esc = S.esc.filter(x => !ids.has(x.tareaId));
}
