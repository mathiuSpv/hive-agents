// Tablero y banda de arriba.
import { esc } from '../base/texto.ts';
import { COLS, COM_TXT, VACIO } from '../dominio/constantes.ts';
import { colEfi } from '../dominio/efimeras.ts';
import { escDe, quienEsc } from '../dominio/escalaciones.ts';
import { S, procs, vivos } from '../dominio/estado.ts';
import { topePrio } from '../dominio/limites.ts';
import { flujoVivo } from '../dominio/flujo.ts';
import { detenido, enEspera } from '../dominio/loop.ts';
import { col, estadoTxt, pasoQueEspera } from '../dominio/tablero.ts';
import { agente, congelada, hijos, idCorto, jefeDe, pasoDe, proy } from '../dominio/tareas.ts';
import type { Columna, Tarea } from '../dominio/tipos.ts';
import { vacio } from './conversacion.ts';
import { CC, ICO, pcol } from './dibujos.ts';
import { $ } from './dom.ts';
import { tarjetaEfi } from './efimeras.ts';
import { flujoCorto } from './flujos.ts';
import { loopCorto } from './loops.ts';
import { boton, insignia, tarjeta, ultimo } from './piezas.ts';
import { ui } from './ui.ts';

function badge(t: Tarea) {
  const f = flujoVivo(t);
  if (f) {
    const x = pasoQueEspera(t) && escDe(pasoQueEspera(t)!.id);
    return insignia(x ? quienEsc(x) : estadoTxt(t), f.estado === 'detenido' || col(t) === 'revisar' ? 'al' : f.estado === 'activo' ? 'run' : '');
  }
  if (t.estado === 'curso') return insignia('Trabajando', 'run');
  if (t.estado === 'encola' || detenido(t)) return insignia(estadoTxt(t));
  if (t.estado === 'interrumpida') return insignia(t.error ? 'Error' : 'Interrumpida', 'al');
  if (t.estado === 'esperando') {
    const x = escDe(t.id);
    return insignia(x ? quienEsc(x) : 'Esperando', x?.nivel === 'vos' ? 'al' : '');
  }
  return '';
}
const card = (t: Tarea) =>
  tarjeta({
    ...t,
    proyecto: proy(t.proyectoId).nombre,
    act: t.act || t.creada,
    idc: idCorto(t),
    idTip: 'ID de la tarea: ' + t.id,
    estado: badge(t),
    pie: `<span class="ag" title="Agente">${ICO.emp}${esc(agente(t))}${t.jefeId ? ` <small>↳ ${esc(jefeDe(t)?.nombre || 'equipo')}</small>` : ''}${hijos(t).some(h => !pasoDe(h)) ? ` <small>👥 ${hijos(t).filter(h => !pasoDe(h)).length}</small>` : ''}${t.comite && t.comite.estado !== 'sin cambios' ? ` <small title="Comité de aprobación">🐝 ${esc(COM_TXT[t.comite.estado] || t.comite.estado)}</small>` : ''}${t.prio === 'alta' ? ' <small>⬆ alta</small>' : t.prio === 'baja' ? ' <small>⬇ baja</small>' : ''}${t.estado === 'encola' && t.frena && !enEspera(t) ? ` <small>⏸ ${t.frena === 'uso' ? 'frenada por uso' : 'espera lugar'}</small>` : ''}</span>${t.ticket ? `<span class="tg">#${esc(t.ticket)}</span>` : ''}`,
    abajo: `${t.loop ? `<span class="cv" title="Loop: vuelta y máximo">${esc(loopCorto(t, t.loop))}</span>` : ''}${t.flujo ? `<span class="cv" title="Workflow: pasos listos y total">${esc(flujoCorto(t, t.flujo))}</span>` : ''}${t.estado === 'curso' ? ultimo(vivos.get(t.id)?.at(-1)) : ''}`
  });
/** Una lectura de la banda de arriba. tip y etiqueta son texto; valor y barra, HTML. */
const lectura = (tip: string, etiqueta: string, valor: string | number, al = false, barra = '') => `<div class="mt${al ? ' al' : ''}" title="${esc(tip)}"><span>${etiqueta}</span><b>${valor}</b>${barra}</div>`;
export function renderTop() {
  const m = (k: 'h5' | 'd7', n: string) => {
    const v = S.uso?.[k];
    const p = v == null ? null : Math.round(v * 100);
    const r = S.uso?.[k === 'h5' ? 'r5' : 'r7'];
    const cuando = r && new Date(r).toLocaleString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
    const tt =
      `Uso del plan · ${n}${p != null ? ': ' + p + '%' : ''}\n` +
      (!r ? 'Todavía sin dato de reinicio' : r > Date.now() ? 'Se reinicia el ' + cuando : `Se reinició el ${cuando}; el próximo horario llega con la próxima respuesta`);
    return lectura(tt, n, p == null ? '—' : p + '%', false, `<i><s class="${(p ?? 0) >= 80 ? 'hot' : ''}" style="width:${p ?? 0}%"></s></i>`);
  };
  const cola = S.tareas.filter(t => t.estado === 'encola' && t.frena !== 'loop').length;
  const vos = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'vos').length;
  const tp = topePrio();
  $('#ro').innerHTML =
    lectura('Trabajando', '▶', procs.size + (S.config.maxPar ? ' / ' + S.config.maxPar : '')) +
    (tp < 2 ? lectura('Freno por uso del plan', '🛑', tp === 0 ? 'solo alta' : 'sin baja', true) : '') +
    lectura('En cola', '⏳', cola) +
    lectura('Esperan tu respuesta', '🙋', vos, !!vos) +
    m('h5', '5 h') +
    m('d7', '7 d');
}
export function renderBoard() {
  // Cada tarjeta se dibuja recién al final: de las hechas se muestran pocas.
  const g: Record<Columna, (() => string)[]> = { porhacer: [], trabajando: [], revisar: [], hecha: [] };
  if (ui.proyecto && !S.proyectos.some(p => p.id === ui.proyecto)) ui.proyecto = null;
  // Los pasos de un workflow van adentro de su tarjeta.
  const E = S.efimeras || [],
    T = S.tareas.filter(t => !pasoDe(t));
  [
    ...T.map(t => ({ p: t.proyectoId, act: t.act || t.creada, c: col(t), html: () => card(t) })),
    ...E.map(e => ({ p: e.proyectoId, act: e.act, c: colEfi(e), html: () => tarjetaEfi(e) }))
  ]
    .filter(x => !ui.proyecto || x.p === ui.proyecto)
    .sort((a, b) => b.act - a.act)
    .forEach(x => g[x.c].push(x.html));
  const nHecha = g.hecha.length;
  g.hecha = g.hecha.slice(0, 5);
  // El filtro cuenta las tarjetas que muestra, también las ephemeral.
  const abiertasDe = (id?: string) => [...T.filter(t => t.estado !== 'hecha'), ...E].filter(x => !id || x.proyectoId === id).length;
  $('#pf').hidden = S.proyectos.length < 2;
  $('#pf').innerHTML =
    boton({ a: 'fp', id: '', clase: ui.proyecto ? '' : 'on' }, `Todos<span>${abiertasDe()}</span>`) +
    S.proyectos.map(p => boton({ a: 'fp', id: p.id, clase: ui.proyecto === p.id ? 'on' : '', attrs: `style="--pc:${pcol(p.id)}"` }, `<i></i>${esc(p.nombre)}<span>${abiertasDe(p.id)}</span>`)).join('');
  $('#board').innerHTML = COLS.map(
    ([k, n]) =>
      `<section class="col ${k}" style="--cc:${CC[k]}"><h2><b><i></i>${n}</b><span>${k === 'hecha' ? nHecha : g[k].length}</span></h2>${g[k].map(f => f()).join('') || vacio(VACIO[k])}${k === 'hecha' && nHecha > 5 ? vacio(`y ${nHecha - 5} más`) : ''}</section>`
  ).join('');
}
export function renderAviso() {
  const n = S.tareas.filter(t => t.estado === 'interrumpida' && !congelada(t)).length;
  const a = $('#aviso');
  a.hidden = !n;
  if (n)
    a.innerHTML = `<p>${n === 1 ? 'Una tarea quedó interrumpida' : `${n} tareas quedaron interrumpidas`}: siguen pendientes y retoman su misma sesión.</p>${boton({ a: 'reanudarTodas', clase: 'pri' }, `Reanudar ${n === 1 ? '' : 'todas'}`)}`;
}
