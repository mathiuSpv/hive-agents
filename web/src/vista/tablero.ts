// Tablero y banda de arriba.
import { esc } from '../base/texto.ts';
import { rel } from '../base/tiempo.ts';
import { COLS, COM_TXT, VACIO } from '../dominio/constantes.ts';
import { colEfi } from '../dominio/efimeras.ts';
import { escDe, quienEsc } from '../dominio/escalaciones.ts';
import { S, procs, vivos } from '../dominio/estado.ts';
import { cat } from '../dominio/eventos.ts';
import { topePrio } from '../dominio/limites.ts';
import { flujoVivo } from '../dominio/flujo.ts';
import { detenido, enEspera } from '../dominio/loop.ts';
import { col, estadoTxt, pasoQueEspera } from '../dominio/tablero.ts';
import { agente, congelada, hijos, idCorto, jefeDe, pasoDe, proy } from '../dominio/tareas.ts';
import type { Columna, Tarea } from '../dominio/tipos.ts';
import { CC, ICO, pcol } from './dibujos.ts';
import { $ } from './dom.ts';
import { tarjetaEfi } from './efimeras.ts';
import { flujoCorto } from './flujos.ts';
import { loopCorto } from './loops.ts';
import { ui } from './ui.ts';

function badge(t: Tarea) {
  const f = flujoVivo(t);
  if (f) {
    const x = pasoQueEspera(t) && escDe(pasoQueEspera(t)!.id);
    return `<span class="bd${f.estado === 'detenido' || col(t) === 'revisar' ? ' al' : f.estado === 'activo' ? ' run' : ''}">${x ? quienEsc(x) : estadoTxt(t)}</span>`;
  }
  if (t.estado === 'curso') return '<span class="bd run">Trabajando</span>';
  if (t.estado === 'encola' || detenido(t)) return `<span class="bd">${estadoTxt(t)}</span>`;
  if (t.estado === 'interrumpida') return `<span class="bd al">${t.error ? 'Error' : 'Interrumpida'}</span>`;
  if (t.estado === 'esperando') {
    const x = escDe(t.id);
    return `<span class="bd${x?.nivel === 'vos' ? ' al' : ''}">${x ? quienEsc(x) : 'Esperando'}</span>`;
  }
  return '';
}
function card(t: Tarea) {
  const p = proy(t.proyectoId);
  const v = vivos.get(t.id);
  const ult = t.estado === 'curso' && v?.length ? v[v.length - 1] : null;
  return `<button class="card${ui.sel === t.id ? ' on' : ''}" style="--pc:${pcol(t.proyectoId)}" data-a="abrir" data-id="${esc(t.id)}"><span class="cp"><span>${esc(p.nombre)}</span><time>${rel(t.act || t.creada)}</time></span><span class="ct">${esc(t.titulo)}</span><span class="cf"><span class="ag" title="Agente">${ICO.emp}${esc(agente(t))}${t.jefeId ? ` <small>↳ ${esc(jefeDe(t)?.nombre || 'equipo')}</small>` : ''}${hijos(t).some(h => !pasoDe(h)) ? ` <small>👥 ${hijos(t).filter(h => !pasoDe(h)).length}</small>` : ''}${t.comite && t.comite.estado !== 'sin cambios' ? ` <small title="Comité de aprobación">🐝 ${esc(COM_TXT[t.comite.estado] || t.comite.estado)}</small>` : ''}${t.prio === 'alta' ? ' <small>⬆ alta</small>' : t.prio === 'baja' ? ' <small>⬇ baja</small>' : ''}${t.estado === 'encola' && t.frena && !enEspera(t) ? ` <small>⏸ ${t.frena === 'uso' ? 'frenada por uso' : 'espera lugar'}</small>` : ''}</span>${t.ticket ? `<span class="tg">#${esc(t.ticket)}</span>` : ''}<span class="tid" title="ID de la tarea: ${esc(t.id)}">${esc(idCorto(t))}</span>${badge(t)}</span>${t.loop ? `<span class="cv" title="Loop: vuelta y máximo">${esc(loopCorto(t, t.loop))}</span>` : ''}${t.flujo ? `<span class="cv" title="Workflow: pasos listos y total">${esc(flujoCorto(t, t.flujo))}</span>` : ''}${ult ? `<span class="cl">${ICO[ult.k === 'tool' ? cat(ult.tool) : ult.k] || ICO.other}<span>${esc(ult.s.slice(0, 140))}</span></span>` : ''}</button>`;
}
export function renderTop() {
  const m = (k: 'h5' | 'd7', n: string) => {
    const v = S.uso?.[k];
    const p = v == null ? null : Math.round(v * 100);
    const r = S.uso?.[k === 'h5' ? 'r5' : 'r7'];
    const tt =
      'Uso del plan · ' +
      n +
      (p != null ? ': ' + p + '%' : '') +
      (r
        ? r > Date.now()
          ? '\nSe reinicia el ' +
            new Date(r).toLocaleString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
          : '\nSe reinició el ' +
            new Date(r).toLocaleString('es-AR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) +
            '; el próximo horario llega con la próxima respuesta'
        : '\nTodavía sin dato de reinicio');
    return `<div class="mt" title="${esc(tt)}"><span>${n}</span><b>${p == null ? '—' : p + '%'}</b><i><s class="${(p ?? 0) >= 80 ? 'hot' : ''}" style="width:${p ?? 0}%"></s></i></div>`;
  };
  const cola = S.tareas.filter(t => t.estado === 'encola' && t.frena !== 'loop').length;
  const vos = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'vos').length;
  const tp = topePrio();
  $('#ro').innerHTML =
    `<div class="mt" title="Trabajando"><span>▶</span><b>${procs.size}${S.config.maxPar ? ' / ' + S.config.maxPar : ''}</b></div>${tp < 2 ? `<div class="mt al" title="Freno por uso del plan"><span>🛑</span><b>${tp === 0 ? 'solo alta' : 'sin baja'}</b></div>` : ''}<div class="mt" title="En cola"><span>⏳</span><b>${cola}</b></div><div class="mt${vos ? ' al' : ''}" title="Esperan tu respuesta"><span>🙋</span><b>${vos}</b></div>${m('h5', '5 h')}${m('d7', '7 d')}`;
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
    `<button data-a="fp" data-id="" class="${ui.proyecto ? '' : 'on'}">Todos<span>${abiertasDe()}</span></button>${S.proyectos.map(p => `<button data-a="fp" data-id="${esc(p.id)}" class="${ui.proyecto === p.id ? 'on' : ''}" style="--pc:${pcol(p.id)}"><i></i>${esc(p.nombre)}<span>${abiertasDe(p.id)}</span></button>`).join('')}`;
  $('#board').innerHTML = COLS.map(
    ([k, n]) =>
      `<section class="col ${k}" style="--cc:${CC[k]}"><h2><b><i></i>${n}</b><span>${k === 'hecha' ? nHecha : g[k].length}</span></h2>${g[k].map(f => f()).join('') || `<p class="vac">${VACIO[k]}</p>`}${k === 'hecha' && nHecha > 5 ? `<p class="vac">y ${nHecha - 5} más</p>` : ''}</section>`
  ).join('');
}
export function renderAviso() {
  const n = S.tareas.filter(t => t.estado === 'interrumpida' && !congelada(t)).length;
  const a = $('#aviso');
  a.hidden = !n;
  if (n)
    a.innerHTML = `<p>${n === 1 ? 'Una tarea quedó interrumpida' : `${n} tareas quedaron interrumpidas`}: siguen pendientes y retoman su misma sesión.</p><button class="pri" data-a="reanudarTodas">Reanudar ${n === 1 ? '' : 'todas'}</button>`;
}
