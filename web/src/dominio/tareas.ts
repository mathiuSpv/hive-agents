// Búsquedas y cambios sobre tareas, proyectos y equipos.
import { relativa } from '../base/rutas.ts';
import { uid } from '../base/texto.ts';
import { feed } from './chat.ts';
import { MOD } from './constantes.ts';
import { S, home, procs, vivos } from './estado.ts';
import { cat } from './eventos.ts';
import type { PedidoEquipo } from './acciones.ts';
import type { Aviso, Modelo, Proyecto, Tarea } from './tipos.ts';

interface ArchivoTocado {
  f: string;
  /** Lecturas, ediciones y hora del último uso. */
  l: number;
  e: number;
  u: number;
}

/** Busca por id completo o por sus primeros 6 caracteres o más, si no hay dudas. */
export const buscarId = <T extends { id: string }>(L: T[], id: unknown): T | undefined => {
  if (!id) return;
  const q = String(id).trim().toLowerCase();
  const exacta = L.find(t => t.id === q);
  if (exacta || q.length < 6 || !/^[0-9a-f-]+$/.test(q)) return exacta;
  const R = L.filter(t => t.id.startsWith(q));
  return R.length === 1 ? R[0] : undefined;
};
export const tarea = (id: unknown) => buscarId(S.tareas, id);
export const idCorto = (t?: { id: string } | null) => String(t?.id || '').slice(0, 8);
export const proy = (id: string): Proyecto => S.proyectos.find(p => p.id === id) || { id: '', nombre: '(sin proyecto)', path: home };
export const tk = (t: Tarea) => (t.ticket ? ` (ticket ${t.ticket})` : '');
export const relp = (f: unknown, t: Tarea) => relativa(String(f || ''), t.worktree || proy(t.proyectoId).path || '');
export function archivos(t: Tarea) {
  const m = new Map<string, ArchivoTocado>();
  for (const e of vivos.get(t.id) || []) {
    if (e.k !== 'tool') continue;
    const c = cat(e.tool);
    const f = e.input?.file_path || e.input?.notebook_path;
    if (!f || (c !== 'edit' && c !== 'read')) continue;
    const a = m.get(f) || { f, l: 0, e: 0, u: 0 };
    if (c === 'edit') a.e++;
    else a.l++;
    a.u = e.t || a.u;
    m.set(f, a);
  }
  return [...m.values()].sort((a, b) => b.e - a.e || b.l - a.l);
}
export const buscarProy = (v: unknown) =>
  S.proyectos.find(p => p.id === v) || S.proyectos.find(p => p.nombre.toLowerCase() === String(v || '').toLowerCase());
export function nombrar() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ',
    N = '23456789',
    r = (x: string) => x[crypto.getRandomValues(new Uint32Array(1))[0]! % x.length];
  const usados = new Set(S.tareas.map(t => t.nombre));
  for (;;) {
    const c = [r(L), r(N), r(L + N)].sort(() => Math.random() - 0.5).join(''),
      n = 'Agent-' + c;
    if (!usados.has(n)) return n;
  }
}
export const agente = (t: Tarea) => (t.nombre ? t.nombre + ' · ' : '') + (t.rol || 'general');
export const hijos = (t: Tarea) => S.tareas.filter(h => h.jefeId === t.id);
export const jefeDe = (t?: Tarea | null) => (t?.jefeId ? tarea(t.jefeId) : null);
export function linaje(t: Tarea) {
  const L: Tarea[] = [];
  let j = jefeDe(t),
    n = 0;
  while (j && n++ < 8) {
    L.push(j);
    j = jefeDe(j);
  }
  return L;
}
export function equipoDe(t: Tarea) {
  const j = jefeDe(t),
    lid = j || (hijos(t).length ? t : null);
  return lid ? [lid, ...hijos(lid)] : [];
}
export function aBandeja(j: Tarea, k: Aviso['k'], s: string) {
  (j.bandeja || (j.bandeja = [])).push({ k, s, t: Date.now() });
}
/** La detuvieron o la sacaron de la cola: las fallas dejan error. */
const cancelada = (t: Tarea) => t.estado === 'interrumpida' && !t.error;
/** Un aviso automático. Si está trabajando lo recibe al terminar el turno; si no, sigue ahora con ese mensaje, salvo que arrastre algo que se canceló. */
export function entregar(t: Tarea, msg: string) {
  if (procs.has(t.id) || ['curso', 'encola'].includes(t.estado) || (cancelada(t) && (t.mensaje || t.permisosTurno?.length))) aBandeja(t, 'msg', msg);
  else encolar(t, msg);
}
export function crearHijo(j: Tarea, h: PedidoEquipo | null | undefined) {
  if (!h || hijos(j).length >= 12) return null;
  const now = Date.now();
  const pide = String(h.nombre || '').trim();
  const t: Tarea = {
    id: uid(),
    nombre: nombrar(),
    ...(pide ? { alias: pide.slice(0, 40) } : {}),
    titulo:
      String(h.titulo || 'Ayuda')
        .trim()
        .slice(0, 140) || 'Ayuda',
    detalle: String(h.detalle || ''),
    proyectoId: j.proyectoId,
    rol:
      String(h.rol || 'general')
        .trim()
        .slice(0, 40) || 'general',
    ticket: j.ticket || '',
    usarWt: false,
    worktree: j.worktree || null,
    rama: j.rama || null,
    entorno: j.entorno,
    modelo: MOD.includes(h.modelo as Modelo) ? (h.modelo as Modelo) : '',
    prio: j.prio || 'normal',
    estado: 'encola',
    creada: now,
    act: now,
    colaT: now,
    origen: 'equipo',
    jefeId: j.id
  };
  S.tareas.push(t);
  feed(j, 'on', 'Sumó a ' + agente(t) + ': ' + t.titulo);
  return t;
}
export const porNombre = (L: Tarea[], n: unknown) => {
  const q = String(n || '')
    .trim()
    .toLowerCase();
  return L.find(h => (h.nombre || '').toLowerCase() === q) || L.find(h => (h.alias || '').toLowerCase() === q);
};
/** Deja el mensaje para el próximo turno, después de los que ya esperaban. Sin sesión, ese turno es el pedido inicial: va al detalle. */
export function sumarMensaje(t: Tarea, msg: string) {
  if (t.sesion) t.mensaje = t.mensaje ? t.mensaje + '\n\n' + msg : msg;
  else t.detalle = (t.detalle ? t.detalle + '\n\n' : '') + 'Agregado antes de arrancar:\n\n' + msg;
  t.act = Date.now();
}
export function encolar(t: Tarea | null | undefined, msg?: string) {
  if (!t) return;
  // Con el proceso vivo, al terminar el turno se pisaría el estado y el mensaje no saldría nunca.
  if (procs.get(t.id)) {
    if (msg) aBandeja(t, 'msg', msg);
    return;
  }
  if (msg) sumarMensaje(t, msg);
  t.estado = 'encola';
  t.colaT = Date.now();
  t.error = null;
  t.act = Date.now();
}
/** Un mensaje de la persona o del Orquestador. Reemplaza lo que se canceló. */
export function escribirle(t: Tarea, msg: string) {
  if (cancelada(t)) {
    t.mensaje = null;
    t.permisosTurno = [];
    t.cierre = false;
    // Las novedades del equipo no las canceló nadie: le llegan después.
    if (t.novedades) t.bandeja = [...t.novedades, ...(t.bandeja || [])];
    delete t.novedades;
  }
  encolar(t, msg);
}
/** El arranque se cortó antes de abrir la sesión: nadie leyó lo que se mandó, y queda para el próximo. Devuelve si había algo. */
export function devolver(t: Tarea) {
  const x = t.sinLeer;
  if (!x) return false;
  delete t.sinLeer;
  if (x.nueva) t.sesion = null;
  else t.mensaje = x.mensaje;
  if (x.novedades) t.novedades = x.novedades;
  t.permisosTurno = x.permisosTurno || [];
  return true;
}
/** Al abrir la app: lo que estaba trabajando se cortó al cerrarla. */
export function retomarTareas() {
  for (const t of S.tareas) {
    if (t.estado === 'curso') t.estado = 'interrumpida';
    // También si figura esperando: le estaban leyendo un artifact, y eso se cortó.
    if (devolver(t)) {
      t.estado = 'interrumpida';
      t.error = 'HiveAgents se cerró antes de que empezara.';
    }
  }
}
