// El Orquestador: un turno por vez, con cola de mensajes y decisión automática de consultas y revisiones.
import { emitir } from '../base/bus.ts';
import { enLinux } from '../base/sistema.ts';
import { isRes } from '../base/eventos.ts';
import { uid } from '../base/texto.ts';
import { parseOrq } from '../dominio/bloques.ts';
import { chatSis } from '../dominio/chat.ts';
import { AUTO_OK, DIRECTAS, FUERA, FUERA_WSL, OK_VENCE, ROT } from '../dominio/constantes.ts';
import { escId } from '../dominio/escalaciones.ts';
import { entGeneral, lugarGeneral } from '../dominio/entornos.ts';
import { S } from '../dominio/estado.ts';
import { resTool, textoRes } from '../dominio/eventos.ts';
import { contesta, vigente } from '../dominio/pedidos-ok.ts';
import { notaTurno, promptRevision, sisOrq, snapshot } from '../dominio/prompts.ts';
import { tarea } from '../dominio/tareas.ts';
import { bloquesMsg, type Evento } from '../base/eventos.ts';
import type { TipoAccion } from '../dominio/acciones.ts';
import type { Mensaje, PasoOrq, PedidoOk } from '../dominio/tipos.ts';
import type { FinClaude, ProcClaude } from '../puente/claude.ts';
import { args } from '../puente/claude.ts';
import { oculta } from '../puente/escritorio.ts';
import { ejecutarPlan, soloPideOk } from './acciones.ts';
import { avisar } from './avisos.ts';
import { tray } from './bandeja.ts';
import { correr } from './claude.ts';
import { aPersona } from './consultas.ts';
import { cadena } from './externas.ts';
import { guardar } from './guardado.ts';
import { mcpEmp } from './mcp.ts';

interface Cita {
  id?: string;
  txt?: string;
  esc?: string | null;
}
interface Pedido {
  /** Aprobado por la persona: puede usar comandos que salen de la máquina. */
  libre?: boolean;
  cita?: Cita | null;
  /** El mensaje ya está en el chat o no es de la persona: no se agrega. */
  yaHist?: boolean;
  /** Pedido automático: consultas que tiene que resolver y tareas que tiene que revisar. */
  revision?: { consultas: string[]; tareas: string[] };
  /** Lo escribió HiveAgents, entero o en parte: no puede contestar por la persona. */
  auto?: boolean;
}
/** Turno en curso. La vista lo lee para mostrar qué está haciendo. */
export const orq = {
  ocupado: false,
  cortado: false,
  proc: null as ProcClaude | null,
  vivo: [] as PasoOrq[],
  t0: 0,
  mcp: null as string | null
};
/** Arma la configuración de MCP del Orquestador. Hay que repetirlo si cambia su entorno. */
export async function prepararOrq() {
  orq.mcp = await mcpEmp({ id: 'chad' }, entGeneral()).catch(() => null);
}
export function vencerOks() {
  const now = Date.now(),
    O = (S.okOrq || []).filter(o => o.estado === 'abierta' && now - (o.t || 0) > OK_VENCE),
    P = (S.orqHist || []).filter(m => m.estado === 'propuesta' && now - (m.t || 0) > OK_VENCE);
  if (!O.length && !P.length) return;
  O.forEach(o => (o.estado = 'vencida'));
  P.forEach(m => (m.estado = 'descartada'));
  const K = S.okOrq || [];
  if (K.length > 60) S.okOrq = K.filter(o => o.estado === 'abierta').concat(K.filter(o => o.estado !== 'abierta').slice(-40));
  chatSis(
    `Vencieron ${O.length + P.length} pedidos del Orquestador sin tu OK (más de 24 h)${O.length ? ': ' + O.map(o => o.que).join('; ') : ''}. Si todavía hace falta alguno, pedíselo de nuevo.`
  );
  guardar();
  emitir('todo');
}
/** Si la sesión creció mucho, o quedó en otro entorno, empieza otra y devuelve lo último que hablaron, para el primer mensaje. */
function rotarOrq() {
  if (!S.orq) return '';
  const H = (S.orqHist || []).filter(m => !m.cola);
  const ult = H.length > 1 ? H[H.length - 2]?.t || 0 : 0;
  const ctx = S.orqCtx || 0;
  const pend = H.some(m => m.estado === 'propuesta') || (S.okOrq || []).some(o => o.estado === 'abierta');
  const pausa = Date.now() - ult > ROT.pausaMs;
  const mudado = (S.orqEnt || 'windows') !== entGeneral();
  if (!mudado && (pend || !(ctx > ROT.max || (ctx > ROT.pausa && pausa)))) return '';
  S.orq = null;
  S.orqCtx = 0;
  S.orqRot = (S.orqRot || 0) + 1;
  const NL = String.fromCharCode(10),
    conv = H.slice(-13, -1)
      .map(
        m =>
          (m.rol === 'vos' ? 'Persona: ' : 'Vos: ') +
          String(m.texto || '')
            .replace(/\s+/g, ' ')
            .slice(0, 350)
      )
      .join(NL);
  return conv ? `${NL}${NL}Arrancás una sesión nueva (la anterior ${mudado ? 'quedó en otro entorno' : 'era muy larga'}). Lo último que hablaron:${NL}${conv}` : '';
}
function oqEvento(o: Evento) {
  if (o.type === 'assistant' && !o.parent_tool_use_id && o.message?.usage) {
    const u = o.message.usage;
    S.orqCtx = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  }
  if (o.type === 'assistant') {
    const sub = !!o.parent_tool_use_id;
    for (const b of bloquesMsg(o)) {
      if (b.type === 'thinking' && !sub) {
        orq.vivo.push({ k: 'pen', s: String(b.thinking || '').trim() || '(razonando…)' });
      } else if (b.type === 'tool_use') orq.vivo.push({ k: sub ? 'sub' : 'tool', s: resTool(b) });
      else if (b.type === 'text' && !sub && b.text?.trim() && !/^\s*[{`]/.test(b.text)) orq.vivo.push({ k: 'txt', s: b.text.trim() });
    }
  } else if (o.type === 'user' && Array.isArray(o.message?.content)) {
    for (const b of o.message.content)
      if (b.type === 'tool_result' && b.is_error) orq.vivo.push({ k: 'err', s: textoRes(b.content).replace(/\s+/g, ' ').slice(0, 200) });
  } else return;
  if (orq.vivo.length > 300) orq.vivo.splice(0, orq.vivo.length - 300);
  emitir('orqAvance');
}
export function cortarOrq() {
  if (!orq.ocupado || !orq.proc) return false;
  orq.cortado = true;
  orq.proc.kill().catch(() => {});
  return true;
}
export function orquestar(texto: string, { libre, cita, yaHist, revision, auto }: Pedido = {}) {
  if (orq.ocupado) return emitir('mensaje', 'El Orquestador todavía está pensando.');
  const H = S.orqHist || [];
  S.orqHist = (yaHist ? H : [...H, { id: uid(), rol: 'vos' as const, texto, cita: cita?.txt, t: Date.now() }]).slice(-60);
  orq.ocupado = true;
  orq.vivo = [];
  emitir('orqEmpezo');
  orq.t0 = Date.now();
  const previo = rotarOrq();
  const nueva = !S.orq,
    sid = S.orq || uid();
  S.orq = sid;
  S.orqEnt = entGeneral();
  const ctx: { final: string | null; err?: boolean; init: boolean } = { final: null, init: false };
  const fin = (r: Pick<FinClaude, 'err'>) => {
    orq.ocupado = false;
    orq.proc = null;
    let resp: Omit<Mensaje, 'id' | 't'>;
    if (orq.cortado) {
      orq.cortado = false;
      if (nueva && !ctx.init) S.orq = null;
      resp = { rol: 'orq', texto: 'Cortado.', acciones: [], estado: 'info' };
    } else if (ctx.final == null || ctx.err) {
      if (nueva && !ctx.init) S.orq = null;
      resp = {
        rol: 'orq',
        texto: 'No pude responder: ' + ((ctx.err && ctx.final) || (r.err || '').trim().slice(-300) || 'error desconocido'),
        acciones: [],
        estado: 'error'
      };
    } else {
      const j = parseOrq(ctx.final);
      if (!revision) S.orqSug = j.siguiente;
      resp = { rol: 'orq', texto: j.respuesta || '(sin texto)', acciones: j.acciones, estado: j.acciones.length ? 'propuesta' : 'info' };
    }
    const m: Mensaje = { ...resp, id: uid(), t: Date.now() },
      acc = m.acciones || [];
    if (orq.vivo.length) m.traza = orq.vivo.slice(-120).map(e => ({ k: e.k, s: e.s.slice(0, 1500) }));
    m.dur = Date.now() - orq.t0;
    orq.vivo = [];
    (S.orqHist ||= []).push(m);
    if (revision) {
      m.auto = true;
      m.tareas = [...revision.tareas, ...revision.consultas.map(id => escId(id)?.tareaId || '')].filter(Boolean);
    }
    const pl =
      m.estado === 'propuesta' &&
      (S.config.orqConfirma === false || acc.every(a => DIRECTAS.has(a.tipo as TipoAccion) || soloPideOk(a)) || (revision && acc.every(a => AUTO_OK.has(a.tipo as TipoAccion))))
        ? ejecutarPlan(m, !revision && !auto)
        : Promise.resolve();
    if (revision)
      pl.finally(() => {
        finRev(revision.tareas, m);
        for (const id of revision.consultas) {
          const x = escId(id);
          if (x && x.estado === 'abierta' && x.nivel === 'chad') aPersona(x);
        }
        tray();
      });
    if (oculta()) avisar('El Orquestador respondió.');
    guardar();
    emitir('todo');
    emitir('planificar');
    setTimeout(() => {
      drenarCola();
      triar();
    }, 50);
  };
  try {
    orq.proc = correr({
      lugar: lugarGeneral(),
      a: args({
        nueva,
        sesion: sid,
        modelo: S.config.mPm,
        sistema: sisOrq(),
        nombre: 'Orquestador (HiveAgents)',
        modo: 'skip',
        denegar: libre ? null : entGeneral() === 'windows' && !enLinux() ? FUERA : [...FUERA, ...FUERA_WSL],
        mcp: orq.mcp
      }),
      prompt: `Recordá: contestá rápido; si hay un próximo pedido obvio de la persona, ponelo en "siguiente"; lo que lleve más de 2 o 3 comandos cortos, delegalo en una tarea. Nunca abras un navegador visible (Playwright siempre headless); si la persona tiene que iniciar sesión, usá abrir_login. ${notaTurno(!!libre)}${previo}
Estado actual del tablero:\n${snapshot()}\n\n${revision ? 'Consultas de agentes para decidir:' : 'Pedido de la persona:'}\n${cita ? '(Responde a este mensaje tuyo: «' + cita.txt + '»' + (cita.esc ? ' — consulta ' + cita.esc : '') + ')\n' : ''}${texto}`,
      log: 'orquestador',
      onEvent: o => {
        if (o.type === 'system' && o.subtype === 'init') ctx.init = true;
        if (isRes(o)) {
          ctx.final = o.result ?? '';
          ctx.err = !!o.is_error;
        }
        oqEvento(o);
      },
      onFin: fin
    });
  } catch (e) {
    fin({ err: (e as Error).message });
  }
  guardar();
  emitir('todo');
}
/** Las tareas que el Orquestador no resolvió quedan para la persona. */
function finRev(ids: string[], m: Mensaje) {
  let hizo = false;
  for (const id of ids) {
    const t = tarea(id);
    if (!t || !t.porChad) continue;
    delete t.porChad;
    if (t.estado === 'revisar') avisar(`Terminó su turno: ${t.titulo}`);
    else {
      hizo = true;
      if (t.estado !== 'hecha') t.revAuto = (t.revAuto || 0) + 1;
    }
  }
  if (hizo || (m.resultados || []).some(r => r === 'ok')) avisar('Orquestador: ' + String(m.texto || '').slice(0, 250));
}
export function alOrquestador(txt: string) {
  if (orq.ocupado) {
    (S.orqHist || (S.orqHist = [])).push({ id: uid(), rol: 'vos', texto: txt, auto: true, cola: true, t: Date.now() });
    emitir('todo');
  } else orquestar(txt, { yaHist: true, auto: true });
}
/** Le pasa al Orquestador las consultas y revisiones que puede resolver sin la persona. */
export function triar() {
  if (orq.ocupado) return;
  const X = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'chad'),
    R = S.tareas.filter(t => t.porChad && t.estado === 'revisar');
  if (!X.length && !R.length) return;
  orquestar(promptRevision(X, R), { yaHist: true, revision: { consultas: X.map(x => x.id), tareas: R.map(t => t.id) } });
}
/** Mensaje de la persona. Si el Orquestador está ocupado queda en cola. */
export function pedirAlOrquestador(s: string, c?: Cita | null) {
  cadena.n = 0;
  const m: Mensaje = { id: uid(), rol: 'vos', texto: s, cita: c?.txt, t: Date.now() };
  if (c) Object.assign(m, { citaEsc: c.esc || null, citaId: c.id });
  (S.orqHist ||= []).push(m);
  if (orq.ocupado) {
    m.cola = true;
    guardar();
    emitir('todo');
    return;
  }
  if (!contestarOk(m)) orquestar(s, { cita: c, yaHist: true });
}
/** Aprueba o rechaza un pedido, desde el botón o (con m) por lo que escribió la persona. Devuelve por qué no se pudo. */
export function resolverOk(o: PedidoOk | undefined, aprobar: boolean, m?: Mensaje) {
  if (o?.estado !== 'abierta') return 'Ese pedido ya no está pendiente.';
  if (!vigente(o)) {
    vencerOks();
    return 'Ese pedido venció: pedíselo de nuevo al Orquestador.';
  }
  if (!aprobar) {
    o.estado = 'rechazada';
    if (m) chatSis('Rechazado, no lo ejecuté: ' + o.que);
    else (S.orqHist ||= []).push({ id: uid(), rol: 'vos', texto: 'Rechacé: ' + o.que, t: Date.now() });
    guardar();
    emitir('todo');
    return;
  }
  if (o.acciones) {
    o.estado = 'aprobada';
    ejecutarPlan(chatSis('Ejecuto lo que aprobaste: ' + o.que, { acciones: o.acciones }), true, true);
    return;
  }
  if (orq.ocupado) return 'El Orquestador está pensando: aprobalo cuando termine.';
  cadena.n = 0;
  o.estado = 'aprobada';
  orquestar('OK de la persona para: ' + o.que + (o.como ? '\n' + o.como : '') + '\nEjecutalo ahora.', { libre: true, yaHist: !!m });
  return;
}
/** Si el mensaje contesta un pedido de OK, lo resuelve y devuelve true. Si no está claro cuál, le pide a la persona que elija. */
function contestarOk(m: Mensaje) {
  const c = contesta(m);
  if (!c) return false;
  if (c.claro) return !resolverOk(c.pedidos[0], c.v === 'si', m);
  const n = c.pedidos.length;
  chatSis(`No ejecuté nada: ${n > 1 ? `hay ${n} pedidos esperando tu OK y no sé a cuál contestás` : 'no sé si contestás este pedido'}. Elegí con los botones; si hablabas de otra cosa, escribilo con más detalle.`, { oks: c.pedidos.map(o => o.id) });
  guardar();
  emitir('todo');
  return true;
}
export function drenarCola() {
  if (orq.ocupado) return;
  const Q = (S.orqHist || []).filter(m => m.cola);
  if (!Q.length) return;
  Q.forEach(m => {
    delete m.cola;
  });
  if (Q.length === 1 && contestarOk(Q[0]!)) return;
  const c = Q.find(m => m.cita);
  const texto =
    Q.length === 1
      ? Q[0]!.texto
      : 'Te mandé varios mensajes seguidos mientras pensabas; tomalos juntos, en orden:\n' +
        Q.map((m, i) => i + 1 + '. ' + (m.cita ? '(sobre «' + m.cita + '») ' : '') + m.texto).join('\n');
  orquestar(texto, { cita: Q.length === 1 && c ? { txt: c.cita, esc: c.citaEsc } : null, yaHist: true, auto: Q.some(m => m.auto) });
}
