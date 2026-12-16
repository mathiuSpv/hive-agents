// Panel de notificaciones: lo que espera a la persona.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { nomNivel, quienEsc } from '../dominio/escalaciones.ts';
import { S } from '../dominio/estado.ts';
import { descItem } from '../dominio/eventos.ts';
import { agente, proy, tarea } from '../dominio/tareas.ts';
import type { Escalacion } from '../dominio/tipos.ts';
import { cerrarHuerfanas } from '../servicios/consultas.ts';
import { om } from './chat.ts';
import { $ } from './dom.ts';
import { ui } from './ui.ts';

export function renderNotif() {
  cerrarHuerfanas();
  const mias = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'vos').sort((a, b) => a.creada - b.creada);
  const ruta = S.esc.filter(x => x.estado === 'abierta' && x.nivel !== 'vos');
  const k = JSON.stringify([
    ui.notif,
    (S.okOrq || []).map(o => o.id + o.estado).join(),
    mias.map(x => x.id),
    (S.orqHist || []).map(m => m.estado).join(),
    ruta.map(x => [x.id, x.nivel, x.enRuta]),
    S.tareas.map(t => t.titulo).join('|').length
  ]);
  if (k === ui.inKey) return;
  ui.inKey = k;
  const planes = (S.orqHist || []).filter(m => m.estado === 'propuesta');
  const oks = (S.okOrq || []).filter(o => o.estado === 'abierta');
  const n = mias.length + planes.length + oks.length;
  const nb = $('#notb');
  nb.textContent = n ? `🔔 ${n}` : '🔔';
  nb.title = n ? `${n} esperan tu OK` : 'Notificaciones';
  nb.classList.toggle('al', n > 0);
  $('#notif').hidden = !ui.notif;
  if (!ui.notif) return;
  const ib = $('#notl');
  ib.innerHTML = `${oks.length + planes.length > 1 ? `<div class="bt end"><button data-a="okTodo" title="Descartar todos los pedidos y planes del Orquestador sin ejecutarlos">Descartar los ${oks.length + planes.length} del Orquestador</button></div>` : ''}${oks.map(o => `<article class="ec"><b class="eh">ORQUESTADOR · fuera de esta máquina</b><div class="eq md">${md(o.que)}</div>${o.como ? `<pre class="cmd">${esc(o.como)}</pre>` : ''}<div class="bt"><button class="pri ib" data-a="okSi" data-id="${esc(o.id)}" title="Aprobar y ejecutar" aria-label="Aprobar y ejecutar">✓</button><button class="ib" data-a="okNo" data-id="${esc(o.id)}" title="Rechazar" aria-label="Rechazar">✕</button></div></article>`).join('')}${mias.map(escCard).join('')}${planes.map(om).join('')}${n ? '' : '<p class="vac">Nada espera tu OK. Los permisos que piden los agentes, las consultas que sus responsables no resuelven y lo que El Orquestador necesita hacer fuera de esta máquina llegan acá.</p>'}${ruta.length ? `<h3>Subiendo por la cadena</h3>${ruta.map(x => `<button class="ruta" data-a="abrir" data-id="${esc(x.tareaId)}"><b>${quienEsc(x)}${x.enRuta ? ', pensando' : ''}</b><span>${esc(x.tipo === 'consulta' ? x.pregunta : '')}</span><small>${esc(tarea(x.tareaId)?.titulo)}</small></button>`).join('')}` : ''}`;
}
function escCard(x: Escalacion) {
  const t = tarea(x.tareaId);
  if (!t) return '';
  const p = proy(t.proyectoId);
  const id = esc(x.id);
  const head = `<button class="eh" data-a="abrir" data-id="${esc(x.tareaId)}">${esc(agente(t))} · ${esc(p.nombre)} · ${esc(t.titulo)}</button>`;
  if (x.tipo === 'permiso')
    return `<article class="ec">${head}<p class="eq">Pide permiso para:</p>${x.items.map(i => `<code class="cmd">${esc(descItem(i))}</code>`).join('')}${x.texto ? `<details><summary>Lo que dijo el empleado</summary><div class="md">${md(x.texto)}</div></details>` : ''}<input id="m-${id}" placeholder="Motivo, si rechazás"><div class="bt"><button class="pri ib" data-a="aprobar" data-id="${id}" title="Aprobar y seguir" aria-label="Aprobar y seguir">✓</button><button class="ib" data-a="rechazar" data-id="${id}" title="Rechazar" aria-label="Rechazar">✕</button></div></article>`;
  return `<article class="ec">${head}<div class="eq md">${md(x.pregunta)}</div>${x.contexto ? `<div class="ex md">${md(x.contexto)}</div>` : ''}${(x.trail || []).map(r => `<p class="tr"><b>${esc(nomNivel(r.nivel, r.quien))}:</b> ${esc(r.motivo || 'no pudo decidir')}</p>`).join('')}${x.opciones?.length ? `<div class="op">${x.opciones.map((o, i) => `<button data-a="opcion" data-id="${id}" data-i="${i}">${esc(o)}</button>`).join('')}</div>` : ''}<textarea id="r-${id}" rows="3" placeholder="Tu respuesta"></textarea><div class="bt"><button class="pri ib" data-a="responder" data-id="${id}" title="Responder" aria-label="Responder">➤</button></div></article>`;
}
