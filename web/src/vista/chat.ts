// Chat con el Orquestador.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { hora } from '../base/tiempo.ts';
import { describir } from '../dominio/describir.ts';
import { efimera } from '../dominio/efimeras.ts';
import { escId } from '../dominio/escalaciones.ts';
import { S } from '../dominio/estado.ts';
import { agente, tarea } from '../dominio/tareas.ts';
import type { Recibida } from '../dominio/acciones.ts';
import type { Escalacion, Mensaje, PasoOrq, PedidoOk, Tarea } from '../dominio/tipos.ts';
import { orq, pedirAlOrquestador } from '../servicios/orquestador.ts';
import { OQI } from './dibujos.ts';
import { $, onDoc, revBaj } from './dom.ts';
import { phSug, tabSug } from './sugerencias.ts';
import { ui } from './ui.ts';

export function renderChat() {
  const cm = $('#chm');
  if (cm) cm.placeholder = phSug(S.orqSug, 'Pedí lo que necesites: proyectos, tareas, empleados (Ctrl+K · soltá archivos para adjuntar su ruta)');
  const H = S.orqHist || [];
  const ts = S.tareas.filter(t => t.estado !== 'hecha').sort((a, b) => (a.creada || 0) - (b.creada || 0));
  const n = ts.filter(t => t.estado === 'curso').length;
  const k = JSON.stringify([
    H.length,
    H.map(m => (m.estado || '') + (m.cola ? 'c' : '')).join(),
    (S.logins || []).map(l => l.estado[0]).join(''),
    (S.okOrq || []).map(o => o.estado[0] + o.t).join(),
    (S.efimeras || []).map(e => e.id).join(),
    orq.ocupado,
    orq.vivo.length,
    ui.verOrq,
    [...ui.trazas].join(),
    n
  ]);
  if (k === ui.chKey) return;
  ui.chKey = k;
  const l = $('#chl');
  const abajo = l.scrollHeight - l.scrollTop - l.clientHeight < 80;
  l.innerHTML =
    (H.length
      ? H.map(om).join('')
      : '<p class="vac">Escribí abajo lo que necesitás: agregar un proyecto, crear y arrancar tareas, preguntar cómo va algo.</p>') +
    (orq.ocupado ? vivoOrq() : '');
  {
    const cm = $('#chm');
    cm.dataset.ph = cm.dataset.ph || cm.placeholder;
    const nc = H.filter(m => m.cola).length;
    cm.placeholder = orq.ocupado
      ? `El Orquestador está pensando: lo que mandes queda en cola${nc ? ' (' + nc + ')' : ''} · Esc lo corta`
      : cm.dataset.ph;
  }
  $('#chs').textContent = n ? (n === 1 ? '1 agente trabajando' : n + ' agentes trabajando') : '';
  if (abajo || !H.length) l.scrollTop = l.scrollHeight;
  revBaj();
}
function vivoOrq() {
  const u = orq.vivo[orq.vivo.length - 1];
  const ul = u ? (OQI[u.k] || '') + ' ' + String(u.s).replace(/\s+/g, ' ').slice(0, 180) : 'Arrancando…';
  return `<div class="om orq vivo"><b><span><span class="bd run">Pensando</span> <small>Esc corta</small></span>${orq.vivo.length ? `<button type="button" class="rp on" data-a="oqVer" title="Ver qué hace" aria-label="Ver qué hace">${ui.verOrq ? '👁 ✕' : '👁 ' + orq.vivo.length}</button>` : ''}</b>${ui.verOrq ? traza(orq.vivo, true) : `<div class="ult">${esc(ul)}</div>`}</div>`;
}
function traza(L: PasoOrq[], abierta: boolean) {
  return `<ol class="traza">${L.map(e => `<li class="${e.k}"><span>${OQI[e.k] || '·'}</span><div>${e.k === 'pen' || e.k === 'txt' ? md(abierta ? e.s : e.s.slice(0, 1200)) : esc(e.s)}</div></li>`).join('')}</ol>`;
}
/** A qué tareas se refiere un mensaje, con un botón para abrir la primera. */
function reDe(m: Mensaje, xr?: Escalacion | null) {
  if (m.efi) return efimera(m.efi) ? `<button type="button" class="re efi" data-a="abrir" data-id="${esc(m.efi)}">→ Ver tarjeta</button>` : '';
  const ids = [m.tareaId, xr?.tareaId, ...(m.tareas || [])];
  for (const k of String(m.texto || '').matchAll(/\*\*(Agent-[A-Z0-9]{3})\b/g)) {
    const t = S.tareas.find(u => u.nombre === k[1]);
    if (t) ids.push(t.id);
  }
  const T = [...new Set(ids.filter(Boolean))].map(tarea).filter((t): t is Tarea => !!t);
  const t = T[0];
  if (!t) return '';
  return `<button type="button" class="re" data-a="abrir" data-id="${esc(t.id)}" title="${esc(agente(t) + ' · ' + t.titulo)}">→ Re: ${esc(t.nombre || 'Agente')} ${esc(t.titulo)}</button>${
    T.length > 1
      ? `<small class="re2" title="${esc(
          T.slice(1)
            .map(u => u.nombre + ' · ' + u.titulo)
            .join('\n')
        )}">+${T.length - 1}</small>`
      : ''
  }`;
}
/** Un mensaje del chat. */
export function om(m: Mensaje) {
  if (m.rol === 'orq' && m.estado === 'ejecutada' && !String(m.texto || '').trim()) return '';
  const xr = m.esc ? escId(m.esc) : null;
  const resp = xr && xr.estado !== 'abierta';
  if (m.rol === 'vos')
    return `<div class="om vos${m.cola ? ' cola' : ''}">${m.cita ? `<div class="q">${esc(m.cita)}</div>` : ''}${esc(m.auto ? m.texto.split('\n')[0] : m.texto)}${m.cola ? `<span class="enc">⏳ en cola <button type="button" class="rp on" data-a="sacarCola" data-id="${esc(m.id)}" title="Sacar de la cola" aria-label="Sacar de la cola">✕</button></span>` : ''}</div>`;
  const fallas = (m.resultados || []).map((r, j) => (r && r !== 'ok' ? describir(m.acciones![j] as Recibida) + ': ' + r : null)).filter(Boolean);
  const acc =
    m.estado === 'propuesta' && m.acciones?.length
      ? `<ol class="plan">${m.acciones.map(a => `<li>${esc(describir(a as Recibida))}</li>`).join('')}</ol><div class="bt"><button class="pri" data-a="oqEjecutar" data-id="${esc(m.id)}">Ejecutar</button><button data-a="oqDescartar" data-id="${esc(m.id)}">Descartar</button></div>`
      : fallas.length
        ? `<p class="hint">No pude: ${esc(fallas.join(' · '))}</p>`
        : '';
  return `<div class="om orq${m.estado === 'error' ? ' err' : ''}${resp ? ' resp' : ''}" data-mid="${esc(m.id)}"><b><span>ORQUESTADOR · ${hora(m.t)}${resp ? ' · ✓ respondido' : xr ? ' · pendiente en 🔔' : ''}</span>${reDe(m, xr)}${m.traza?.length ? `<button type="button" class="rp" data-a="verTraza" data-id="${esc(m.id)}" title="Pasos" aria-label="Pasos">${ui.trazas.has(m.id) ? '🧭 ✕' : '🧭 ' + m.traza.length}</button>` : ''}<button type="button" class="rp" data-a="citar" data-id="${esc(m.id)}" title="Responder a este mensaje (si seleccionás un texto, responde a esa parte)" aria-label="Responder">↩</button></b>${ui.trazas.has(m.id) && m.traza?.length ? traza(m.traza, true) : ''}<div class="md">${md(m.texto)}</div>${(m.oks || []).map(tarjetaDe).join('')}${m.login ? botonesLogin(m.login) : ''}${m.archivos?.length ? botonesArch(m.archivos) : ''}${acc}</div>`;
}
const botonesArch = (L: string[]) =>
  `<div class="bt">${L.map(r => `<button data-a="abrirArch" data-id="${esc(r)}" title="${esc(r)}">📄 ${esc(String(r).split(/[\\/]/).pop() || r)}</button>`).join('')}</div>`;
/** Un pedido de OK pendiente, igual en el chat y en 🔔. */
export const tarjetaOk = (o: PedidoOk, donde: string) =>
  `<article class="ec"><b class="eh">ORQUESTADOR · ${o.acciones ? 'antes de arrancar' : 'fuera de esta máquina'}</b><div class="eq md">${md(o.que)}</div>${o.como ? `<pre class="cmd">${esc(o.como)}</pre>` : ''}<div class="bt"><button class="pri" data-a="okSi" data-id="${esc(o.id)}" title="Aprobar y ejecutar">✓ Aprobar</button><button data-a="okNo" data-id="${esc(o.id)}" title="Rechazar sin ejecutar">✕ Rechazar</button></div><p class="hint">${donde}</p></article>`;
const OK_TXT: Record<PedidoOk['estado'], string> = { abierta: '', aprobada: '✓ Aprobado', rechazada: '✕ Rechazado', descartada: 'Descartado', vencida: 'Venció sin tu OK' };
function tarjetaDe(id: string) {
  const o = (S.okOrq || []).find(x => x.id === id);
  if (!o) return '';
  if (o.estado !== 'abierta') return `<p class="hint">${OK_TXT[o.estado]}: ${esc(o.que)}</p>`;
  const varios = (S.okOrq || []).filter(x => x.estado === 'abierta').length > 1;
  return tarjetaOk(o, varios ? 'Hay más de un pedido: elegí con el botón.' : 'Usá los botones o contestá <b>ok</b> o <b>no</b> en el chat.');
}
function botonesLogin(id: string) {
  const L = (S.logins || []).find(l => l.id === id);
  if (!L) return '';
  if (L.estado !== 'abierta')
    return `<p class="hint">✅ Login listo${L.como ? ' (' + esc(L.como) + ')' : ''}${L.avisados?.length ? '. Les avisé a ' + esc(L.avisados.join(', ')) : ''}.</p>`;
  return `<div class="bt"><button class="pri" data-a="loginListo" data-id="${esc(id)}" title="Listo, ya inicié sesión" aria-label="Listo, ya inicié sesión">✓ Listo</button><button class="ib" data-a="loginAbrir" data-id="${esc(id)}" title="Abrir de nuevo" aria-label="Abrir de nuevo">↗</button></div>`;
}
export function pintarCita() {
  const q = $('#chq');
  q.hidden = !ui.cita;
  q.innerHTML = ui.cita
    ? `<span>↩ <b>Orquestador</b>: «${esc(ui.cita.txt.length > 160 ? ui.cita.txt.slice(0, 160) + '…' : ui.cita.txt)}»</span><button type="button" data-a="sinCita" aria-label="Quitar cita">×</button>`
    : '';
}
function pedirOq(texto: string) {
  const s = texto.trim();
  if (!s) {
    $('#chm').focus();
    return;
  }
  S.orqSug = null;
  const c = ui.cita;
  ui.cita = null;
  pintarCita();
  pedirAlOrquestador(s, c);
}
export function escucharCita() {
  onDoc('selectionchange', e => {
    const sl = ((e?.target as unknown as Document | undefined)?.defaultView || window).getSelection();
    const t = sl?.toString().trim();
    if (!sl || !t) return;
    const a = sl.anchorNode,
      n = (a?.nodeType === 1 ? (a as HTMLElement) : a?.parentElement)?.closest<HTMLElement>('.om.orq');
    ui.seleccion = n ? { id: n.dataset.mid!, txt: t } : null;
  });
}
export function escucharFormChat() {
  $('#chf').addEventListener('submit', e => {
    e.preventDefault();
    const s = $('#chm').value;
    if (!s.trim()) return;
    $('#chm').value = '';
    pedirOq(s);
  });
  $('#chm').addEventListener('keydown', e => {
    if (tabSug(e, $('#chm'), S.orqSug)) return;
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      $('#chf').requestSubmit();
    }
  });
}
