// Cierre de cada vuelta de un loop: la anota, cierra su equipo y decide si sigue, espera, se pausa o termina.
import { sinBloques } from '../dominio/bloques.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { cerrarEsc, escDe } from '../dominio/escalaciones.ts';
import { procs } from '../dominio/estado.ts';
import { usaComite } from '../dominio/limites.ts';
import { decidir, leerVuelta, loopVivo, palabras } from '../dominio/loop.ts';
import { agente, cancelarPermisos, hijos, sumarMensaje } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { avisar } from './avisos.ts';
import { comite, revisarOChad } from './comite.ts';

/** Espera una respuesta o le quedan novedades sin leer: la vuelta no terminó. */
export const quedaPendiente = (t: Tarea) => !!escDe(t.id) || !!t.bandeja?.length;
const CERO = { durMs: 0, tokIn: 0, tokOut: 0 };
/** Todo lo que gastaron hasta ahora la tarea y los equipos que armó. */
function gasto(t: Tarea): typeof CERO {
  const r = { durMs: t.met?.durMs || 0, tokIn: t.met?.tokIn || 0, tokOut: t.met?.tokOut || 0 };
  for (const h of hijos(t)) {
    const g = gasto(h);
    for (const k of ['durMs', 'tokIn', 'tokOut'] as const) r[k] += g[k];
  }
  return r;
}
/** La vuelta siguiente arma su propio equipo. A los que siguen trabajando, si esta falló, los corta. */
export function cerrarEquipo(t: Tarea, por = '(terminó la vuelta)') {
  for (const h of hijos(t)) {
    cerrarEquipo(h, por);
    const x = escDe(h.id),
      c = procs.get(h.id);
    if (x) cerrarEsc(x, por, 'sistema');
    if (h.estado === 'hecha') continue;
    h.estado = 'hecha';
    h.act = Date.now();
    if (!c) continue;
    h._det = h._cerrar = true;
    c.kill().catch(() => {});
  }
}
/** texto: lo último que dijo el agente. falla: por qué se cortó. empezo: si llegó a recibir el pedido; si no, no dejó sesión. */
export function cerrarVuelta(t: Tarea, { texto = '', falla = '', empezo = true }: { texto?: string; falla?: string; empezo?: boolean }) {
  const l = loopVivo(t)!,
    c = falla ? { cumplido: false, avance: false, falla: true, evidencia: falla.slice(0, 1000), notas: '' } : leerVuelta(texto);
  const g = gasto(t);
  for (const v of l.hist) for (const k of ['durMs', 'tokIn', 'tokOut'] as const) g[k] = Math.max(0, g[k] - v[k]);
  cerrarEquipo(t);
  const x = escDe(t.id);
  if (x) cerrarEsc(x, '(terminó la vuelta)', 'sistema');
  cancelarPermisos(t);
  const avisos: string[] = [];
  if (falla) {
    // Con la vuelta se cierra su sesión: lo que no llegó a leer de la persona va en la próxima; lo del equipo ya no sirve.
    avisos.push(...(t.bandeja || []).filter(b => b.k === 'msg').map(b => b.s));
    t.bandeja = [];
    for (const k of ['sinLeer', 'dudoso', 'novedades'] as const) delete t[k];
  }
  const { loop, d } = decidir(l, c, g, Date.now());
  t.loop = loop;
  if (empezo && t.sesion) loop.previa = t.sesion;
  const fin = loop.estado === 'terminado';
  if (fin) t.sesion = loop.previa || null;
  if (falla) {
    // Si terminó, sigue en esta sesión, que ya tiene lo que recibió.
    const queda = palabras(fin && empezo ? { ...l, dicho: '' } : l, ...avisos);
    t.mensaje = null;
    if (queda) sumarMensaje(t, queda);
  }
  t.sugerencia = null;
  t.error = null;
  t.act = Date.now();
  const n = loop.vuelta,
    dicho = sinBloques(texto);
  feed(t, c.cumplido || c.avance ? 'ok' : 'wt', `🔁 Vuelta ${n} de ${loop.max}: ${c.cumplido ? 'cumplió' : c.avance ? 'con avance' : 'sin avance'}. ${c.evidencia}`);
  if (d.que === 'seguir' || d.que === 'esperar') {
    t.estado = 'encola';
    t.colaT = Date.now();
    return;
  }
  if (d.que !== 'pausa')
    t.final = [`Loop de ${n} ${n === 1 ? 'vuelta' : 'vueltas'}. Condición: ${loop.hasta}. ${d.motivo}`, c.evidencia && 'Evidencia: ' + c.evidencia, dicho]
      .filter(Boolean)
      .join('\n\n')
      .slice(0, 3000);
  if (d.que === 'cumplido') {
    if (usaComite(t)) comite(t);
    else {
      t.estado = 'revisar';
      revisarOChad(t);
    }
    return;
  }
  t.estado = d.que === 'max' ? 'revisar' : 'interrumpida';
  // Si la pausó la persona, ya lo sabe.
  if (l.estado === 'pausado' && d.motivo === l.motivo) return;
  const que = d.que === 'max' ? 'terminó' : 'quedó en pausa';
  avisar(`El loop ${que}: ${t.titulo}. ${d.motivo}`, t.id);
  chatSis(
    `🔁 El loop de **${agente(t)}** ("${t.titulo}") ${que} en la vuelta ${n} de ${loop.max}. ${d.motivo}${c.evidencia && !d.motivo.includes(c.evidencia) ? '\n\nLo último: ' + c.evidencia : ''}${d.que === 'max' ? '' : '\n\nSi querés que siga, reanudalo.'}`,
    { tareaId: t.id }
  );
}
