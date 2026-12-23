// Búsquedas y cambios sobre tareas, proyectos y equipos.
import { relativa } from '../base/rutas.ts';
import { uid } from '../base/texto.ts';
import { feed } from './chat.ts';
import { MOD } from './constantes.ts';
import { S, home, procs, vivos } from './estado.ts';
import { cat } from './eventos.ts';
import { flujoVivo } from './flujo.ts';
import { abrirTurno, anotar, detenido, loopVivo, pausar, recibido, sacar } from './loop.ts';
import type { PedidoEquipo } from './acciones.ts';
import type { Aviso, Envio, Modelo, PasoFlujo, Proyecto, Tarea } from './tipos.ts';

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
export const descendientes = (t: Tarea): Tarea[] => hijos(t).flatMap(h => [h, ...descendientes(h)]);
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
/** El paso que hace, si es parte de un workflow. Lo que el workflow sume después de terminar, para corregir, es un equipo común. */
export const pasoDe = (t?: Tarea | null): PasoFlujo | undefined => (t?.jefeId ? jefeDe(t)?.flujo?.pasos.find(p => p.tareaId === t.id) : undefined);
/** El responsable que puede contestarle. Un workflow no tiene agente mientras corren sus pasos: ellos le preguntan al Orquestador o a la persona. */
export const jefeActivo = (t: Tarea) => {
  const j = jefeDe(t);
  return j && !pasoDe(t) && !['hecha', 'interrumpida'].includes(j.estado) ? j : null;
};
/** Un paso que no sigue hasta que lo decida el workflow: no está en curso, o quedó detenido con el workflow frenado. */
export function pasoQuieto(t: Tarea) {
  const p = pasoDe(t);
  return !!p && (p.estado !== 'curso' || (t.estado === 'interrumpida' && jefeDe(t)!.flujo!.estado !== 'activo'));
}
/** Por qué no se le puede escribir a esa tarea, o ''. Es por el plan: lo aprobado no se modifica y cada paso corre cuando le toca. */
export function sinMensajes(t: Tarea) {
  if (flujoVivo(t)) return 'Es un workflow en marcha: escribile al paso que corresponda.';
  const p = pasoDe(t);
  if (!p) return '';
  if (!flujoVivo(jefeDe(t))) return 'Su workflow ya terminó: escribile al workflow.';
  return p.estado === 'listo' ? 'Ese paso ya terminó: para cambiarlo, rehacelo desde el workflow.' : p.estado === 'pendiente' ? 'A ese paso todavía no le toca.' : '';
}
/** Su equipo de ahora. Cada vuelta de un loop arma el suyo: el de las anteriores ya se cerró. Los pasos de un workflow no son un equipo. */
export const equipoActual = (j: Tarea) => hijos(j).filter(h => (!j.loop || h.estado !== 'hecha') && !pasoDe(h));
export function equipoDe(t: Tarea) {
  if (pasoDe(t)) return [];
  const j = jefeDe(t),
    lid = j || (equipoActual(t).length ? t : null);
  return lid ? [lid, ...equipoActual(lid)] : [];
}
/** El loop en el que trabaja: el suyo o el de su responsable. */
export const loopDe = (t: Tarea) => [t, ...linaje(t)].map(loopVivo).find(l => !!l);
/** Su loop o su workflow está quieto hasta que lo reanuden: ni ella ni su equipo arrancan. */
export const congelada = (t: Tarea) => [t, ...linaje(t)].some(detenido) || pasoQuieto(t) || !!flujoVivo(t);
export function aBandeja(j: Tarea, k: Aviso['k'], s: string, permisos?: string[]) {
  (j.bandeja || (j.bandeja = [])).push({ k, s, t: Date.now(), ...(permisos && { permisos }) });
}
const sinPermisos = (L: Aviso[]) => L.filter(b => !b.permisos);
/** Lo aprobado que todavía no se usó deja de valer, junto con el aviso que lo anuncia. */
export function cancelarPermisos(t: Tarea) {
  if (t.permisosTurno?.length) t.permisosTurno = [];
  if (t.loop) delete t.loop.deVuelta;
  if (t.bandeja) t.bandeja = sinPermisos(t.bandeja);
}
const EJECUTAR = 'ejecutalas ahora y seguí con la tarea.';
/** El mensaje que le anuncia al agente lo que se aprobó. siguio: después del bloqueo hizo otras cosas. */
export const anuncioPermisos = (quien: string, alcance: string, lista: string, siguio = false) =>
  `${quien} aprobó estas acciones para ${alcance}:\n${lista}\n${siguio ? 'Si después del bloqueo ya las resolviste por otra vía, no las repitas. Si no, ' + EJECUTAR : EJECUTAR.replace('e', 'E')}`;
const ANUNCIO = /(?:La persona|El Orquestador) aprobó estas acciones para [^\n]*:\n[\s\S]*?\n[^\n]*ejecutalas ahora y seguí con la tarea\./gi;
/** Lo aprobado que esperaba salir no va más. A diferencia de cancelarPermisos, el mensaje que lo anunciaba pasa a decir que ya no vale. */
export function soltarPermisos(t: Tarea) {
  cancelarPermisos(t);
  if (t.mensaje)
    t.mensaje = t.mensaje.replace(ANUNCIO, 'Un permiso que se te había aprobado no se llegó a usar y ya no vale. No busques otro camino para esas acciones: si todavía hacen falta, intentalas de nuevo y se vuelve a pedir el OK.');
}
/** Lo que se aprobó durante un turno que se cortó va en el que sigue: si no, el agente lo volvería a pedir. */
export function sumarAprobados(t: Tarea) {
  const L = t.sesion ? (t.bandeja || []).filter(b => b.permisos) : [];
  if (!L.length) return;
  t.bandeja = sinPermisos(t.bandeja!);
  t.mensaje = [t.mensaje || 'Seguí con la tarea donde quedaste.', ...L.map(b => b.s)].join('\n\n');
  t.permisosTurno = [...(t.permisosTurno || []), ...L.flatMap(b => b.permisos!)];
}
/** La detuvieron o la sacaron de la cola: las fallas dejan error. Un loop también queda quieto entre vueltas o al reabrir, y ahí nadie canceló nada. */
const cancelada = (t: Tarea) => {
  const l = loopVivo(t);
  return t.estado === 'interrumpida' && !t.error && (!l || !!l.cancelado);
};
/** Un aviso automático. Si está trabajando lo recibe al terminar el turno; si no, sigue ahora con ese mensaje, salvo que arrastre algo que se canceló. */
export function entregar(t: Tarea, msg: string) {
  if (procs.has(t.id) || ['curso', 'encola'].includes(t.estado) || (cancelada(t) && (t.mensaje || t.permisosTurno?.length))) aBandeja(t, 'msg', msg);
  else encolar(t, msg);
}
export function crearHijo(j: Tarea, h: PedidoEquipo | null | undefined) {
  if (!h || equipoActual(j).length >= 12) return null;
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
        // Los agentes de plugins tienen nombres largos (plugin:carpeta:name).
        .slice(0, 120) || 'general',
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
const AGREGADO = 'Agregado antes de arrancar:\n\n';
/** Deja el mensaje para el próximo turno, después de los que ya esperaban. Sin sesión, ese turno es el pedido inicial: va al detalle. El de un loop que ya arrancó no se toca: lo reciben todas las vueltas. escrito: la parte que no es un aviso automático. */
export function sumarMensaje(t: Tarea, msg: string, escrito = msg) {
  const l = loopVivo(t);
  if (t.sesion || l?.vuelta || t.flujo) {
    t.mensaje = t.mensaje ? t.mensaje + '\n\n' + msg : msg;
    if (l && escrito) anotar(l, escrito);
  } else t.detalle = (t.detalle ? t.detalle + '\n\n' : '') + AGREGADO + msg;
  t.act = Date.now();
}
/** permisos: los que anuncia el mensaje. Viajan con él, así valen en ese turno y en ningún otro. escrito: como en sumarMensaje. */
export function encolar(t: Tarea | null | undefined, msg?: string, permisos?: string[], escrito = permisos ? '' : msg) {
  if (!t) return;
  // A un paso que ya cerró, o al que no le toca, no hay nada que decirle; y de un workflow trabajan los pasos.
  const paso = pasoDe(t);
  if (flujoVivo(t) || paso?.estado === 'listo' || paso?.estado === 'pendiente') return;
  // Con el proceso vivo, al terminar el turno se pisaría el estado y el mensaje no saldría nunca.
  if (procs.get(t.id)) {
    if (msg) aBandeja(t, 'msg', msg, permisos);
    return;
  }
  if (msg) sumarMensaje(t, msg, escrito);
  if (permisos) t.permisosTurno = [...(t.permisosTurno || []), ...permisos];
  // Un loop o un paso quieto lo guarda para cuando lo reanuden.
  if (detenido(t) || pasoQuieto(t)) return;
  t.estado = 'encola';
  t.colaT = Date.now();
  t.error = null;
  t.act = Date.now();
}
/** Un mensaje de la persona o del Orquestador. Reemplaza lo que se canceló. Lo aprobado antes ya no vale: puede ser "mejor no". */
export function escribirle(t: Tarea, msg: string) {
  cancelarPermisos(t);
  const l = loopVivo(t);
  if (cancelada(t)) {
    // En un loop, lo que llegó después de detenerlo no se canceló.
    t.mensaje = (l && sacar(t.mensaje, l.cancelado!.mensaje)) || null;
    if (l) {
      l.escrito = sacar(l.escrito, l.cancelado!.escrito);
      delete l.cancelado;
    }
    t.cierre = false;
    // Las novedades del equipo no las canceló nadie: le llegan después.
    if (t.novedades) t.bandeja = [...sinPermisos(t.novedades), ...(t.bandeja || [])];
    delete t.novedades;
    // El mensaje en duda se reemplazó. De lo que iba con él, falta saber si las novedades llegaron.
    if (t.dudoso && !t.dudoso.nueva) t.dudoso = { ...t.dudoso, mensaje: null };
  }
  encolar(t, msg);
}
/** El arranque se cortó sin saber si el agente recibió lo que se mandó: queda para el próximo, salvo que después aparezca en la sesión. Devuelve si había algo. */
export function devolver(t: Tarea) {
  const x = t.sinLeer;
  if (!x) return false;
  delete t.sinLeer;
  if (x.buscar) t.dudoso = x;
  if (x.nueva) t.sesion = null;
  // En un loop, lo que escribió la persona va aparte del pedido también en el primer turno de la vuelta. En un workflow que terminó, en el primero que abre.
  if (!x.nueva || loopVivo(t)?.vuelta || t.flujo) t.mensaje = x.mensaje;
  if (x.novedades) t.novedades = x.novedades;
  t.permisosTurno = x.permisosTurno || [];
  return true;
}
/** Lo que estaba en duda sí había llegado: se sigue en esa sesión, y queda por mandar solo lo que se sumó después. */
export function yaLlego(t: Tarea, x: Envio) {
  const l = loopVivo(t),
    sigue = sacar(t.mensaje, x.mensaje);
  if (x.nueva) {
    t.sesion = x.buscar!.sesion;
    t.mensaje = [t.detalle.slice(x.largo).replaceAll(AGREGADO, '').trim(), (t.loop || t.flujo) && sigue].filter(Boolean).join('\n\n') || null;
    if (l) abrirTurno(l, []);
  } else t.mensaje = sigue || null;
  if (l) {
    recibido(l, x.escrito || '');
    delete l.cancelado;
  }
  if (!x.novedades) return;
  delete t.novedades;
  const suya = (b: Aviso) => x.novedades!.some(v => v.t === b.t && v.s === b.s);
  if (t.bandeja) t.bandeja = t.bandeja.filter(b => !suya(b));
}
/** Un paso que estaba en la cola vuelve a esperar. Lo que iba a recibir queda en su tarea. */
export function aPendiente(p: PasoFlujo, h: Tarea) {
  p.estado = 'pendiente';
  h.estado = h.sesion ? 'interrumpida' : 'nueva';
  delete h.frena;
}
/** Al abrir la app: lo que estaba trabajando se cortó al cerrarla. */
export function retomarTareas() {
  for (const t of S.tareas) {
    const l = loopVivo(t);
    if (t.estado === 'curso') {
      if (l && !t.sinLeer) recibido(l);
      t.estado = 'interrumpida';
      // Versiones anteriores dejaban acá lo aprobado durante el turno, sin que el agente lo supiera.
      if (t.permisosTurno?.length) t.permisosTurno = [];
    }
    if (t.estado === 'encola' && t.sinLeer) {
      // Se cerró justo al lanzarla: lo que hay que mandar sigue en la tarea.
      t.dudoso = t.sinLeer;
      delete t.sinLeer;
    }
    // También si figura esperando: le estaban leyendo un artifact, y eso se cortó. Si la persona la marcó hecha, sigue hecha.
    if (devolver(t) && t.estado !== 'hecha') {
      t.estado = 'interrumpida';
      t.error = 'HiveAgents se cerró antes de que contestara.';
    }
    // Lo que se aprobó y no se usó no espera en una tarea cerrada: si la reabren, podría repetir algo ya hecho.
    if (t.estado === 'hecha' && t.permisosTurno?.length) soltarPermisos(t);
    // Un loop no sigue solo al abrir, esté donde esté: lo reanuda la persona.
    if (!l) continue;
    if (l.estado === 'activo') pausar(t, 'Se cerró HiveAgents.');
    if (['curso', 'encola', 'esperando'].includes(t.estado)) t.estado = 'interrumpida';
  }
  // Un workflow tampoco. Lo que estaba en la cola vuelve a esperar su turno; lo que estaba trabajando queda para retomarlo en su sesión.
  for (const t of S.tareas) {
    const f = flujoVivo(t);
    if (!f) continue;
    if (f.estado === 'activo') {
      f.estado = 'pausado';
      f.motivo = 'Se cerró HiveAgents.';
    }
    for (const p of f.pasos) {
      const h = p.estado === 'curso' && tarea(p.tareaId);
      if (!h) {
        if (p.estado === 'curso') p.estado = 'pendiente';
        continue;
      }
      if (h.estado === 'encola') aPendiente(p, h);
      else h.estado = 'interrumpida';
    }
  }
}
