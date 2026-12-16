// Ephemeral tasks: crearlas, correrlas, detenerlas, reintentarlas y borrarlas. Arrancan enseguida, sin pasar por la cola.
import { emitir } from '../base/bus.ts';
import { isRes } from '../base/eventos.ts';
import { uid } from '../base/texto.ts';
import { chatSis } from '../dominio/chat.ts';
import { MOD } from '../dominio/constantes.ts';
import { tituloEfi } from '../dominio/efimeras.ts';
import { entGeneral, entProy, lugarGeneral, lugarProy } from '../dominio/entornos.ts';
import { S, permBase, vivos } from '../dominio/estado.ts';
import { entradas } from '../dominio/eventos.ts';
import { notaSes, sisEfi } from '../dominio/prompts.ts';
import { buscarProy } from '../dominio/tareas.ts';
import type { De } from '../dominio/acciones.ts';
import type { Contexto, Efimera, Modelo } from '../dominio/tipos.ts';
import { args, type ProcClaude } from '../puente/claude.ts';
import { oculta } from '../puente/escritorio.ts';
import { avisar } from './avisos.ts';
import { correr } from './claude.ts';
import { guardar, idxSync, push } from './guardado.ts';
import { notaRelacionadas } from './historial.ts';
import { mcpEmp } from './mcp.ts';
import { limpiarPw, prepSesiones } from './sesiones.ts';

/** Un intento. Sin proc todavía se está preparando. Si deja de ser el de corridas, lo que haga ya no cuenta. */
interface Intento {
  proc?: ProcClaude;
  detenida?: boolean;
}
const corridas = new Map<string, Intento>();

export function crearEfimera(a: De<'ephemeral'>) {
  const p = a.proyecto ? buscarProy(a.proyecto) : null;
  if (a.proyecto && !p) return 'No existe ese proyecto.';
  const pedido = String(a.pedido || '').trim();
  if (!pedido) return 'Falta el pedido.';
  const now = Date.now();
  const e: Efimera = { id: uid(), proyectoId: p?.id || '', pedido, estado: 'nueva', creada: now, act: now };
  if (MOD.includes(a.modelo as Modelo)) e.modelo = a.modelo as Modelo;
  (S.efimeras ||= []).push(e);
  lanzar(e);
  return 'ok';
}
async function lanzar(e: Efimera) {
  const yo: Intento = {};
  corridas.set(e.id, yo);
  vivos.delete(e.id);
  delete e.error;
  e.estado = 'nueva';
  e.act = Date.now();
  guardar();
  emitir('todo');
  const p = e.proyectoId ? buscarProy(e.proyectoId) : null;
  if (e.proyectoId && !p) return terminar(e, yo, { error: 'Su proyecto ya no está en HiveAgents.' });
  const ent = p ? entProy(p) : entGeneral(),
    lugar = p ? lugarProy(p) : lugarGeneral();
  const ses = await prepSesiones({ id: e.id, proyectoId: p ? p.id : 'home' }, ent).catch(() => []),
    sm = ses.find(x => x.slug === S.config.cuentaDef) || ses[0],
    mcp = await mcpEmp(p || { id: 'home' }, ent, { id: e.id }, sm).catch(() => null),
    rel = await notaRelacionadas({ id: e.id, proyectoId: e.proyectoId, titulo: e.pedido, detalle: '' });
  // Mientras preparaba pudieron detenerla, borrarla o reintentarla.
  if (corridas.get(e.id) !== yo) return limpiarPw();
  const a = args({
    nueva: true,
    sesion: uid(),
    modelo: e.modelo || S.config.mEmp,
    sistema: sisEfi(p),
    nombre: ('Ephemeral: ' + e.pedido).slice(0, 60),
    modo: S.config.modo,
    permisos: permBase(),
    denegar: ['Edit', 'Write', 'NotebookEdit'],
    mcp
  });
  a.push('--no-session-persistence');
  let fin = '',
    err = '';
  const t0 = Date.now(),
    cx: Contexto = { tools: {}, by: {} };
  e.estado = 'curso';
  e.act = t0;
  try {
    yo.proc = correr({
      lugar,
      a,
      prompt: e.pedido + rel + notaSes(ses, sm),
      onEvent: o => {
        if (corridas.get(e.id) !== yo) return;
        if (isRes(o)) {
          if (o.is_error) err = String(o.result || 'error');
          else fin = (o.result ?? '').trim();
        }
        for (const x of entradas(o, cx)) push(e.id, x);
      },
      onFin: r => {
        const motivo = (err || r.err).trim().slice(-400) || (r.code ? `El proceso terminó con código ${r.code}.` : 'Terminó sin dar una respuesta.');
        terminar(e, yo, { ...(fin ? { resultado: fin } : { error: yo.detenida ? 'La detuviste.' : motivo }), durMs: Date.now() - t0 });
      }
    });
  } catch (x) {
    terminar(e, yo, { error: (x as Error).message });
  }
  guardar();
  emitir('todo');
}
function terminar(e: Efimera, yo: Intento, r: Pick<Efimera, 'resultado' | 'error' | 'durMs'>) {
  if (corridas.get(e.id) !== yo) return limpiarPw();
  corridas.delete(e.id);
  Object.assign(e, r);
  e.estado = r.error ? 'interrumpida' : 'revisar';
  e.act = Date.now();
  limpiarPw();
  if (!yo.detenida || !r.error) {
    const s = `Ephemeral task ${r.error ? 'sin terminar' : 'lista'}: ${tituloEfi(e, 100)}`;
    // Un solo aviso por tarjeta: si se reintentó, el anterior ya no dice nada.
    S.orqHist = (S.orqHist || []).filter(m => m.efi !== e.id);
    chatSis('⚡ ' + s, { efi: e.id });
    emitir('chat');
    if (oculta()) avisar(s, e.id);
  }
  guardar();
  emitir('todo');
}
export function detenerEfimera(e: Efimera) {
  const c = corridas.get(e.id);
  if (!c) return false;
  c.detenida = true;
  if (c.proc) c.proc.kill().catch(() => {});
  else terminar(e, c, { error: 'La detuviste antes de que arrancara.' });
  return true;
}
export function reintentarEfimera(e: Efimera) {
  if (e.estado !== 'interrumpida') return false;
  lanzar(e);
  return true;
}
/** La borra del tablero y del estado, esté como esté. Si terminó, el índice del historial conserva su resumen. */
export function finalizarEfimera(e: Efimera) {
  idxSync(false);
  const c = corridas.get(e.id);
  corridas.delete(e.id);
  S.efimeras = (S.efimeras || []).filter(x => x !== e);
  vivos.delete(e.id);
  // Si estaba trabajando, la copia del perfil se borra cuando cierra el proceso, que la tiene abierta.
  if (c?.proc) c.proc.kill().catch(() => {});
  else limpiarPw();
  guardar();
  emitir('todo');
}
