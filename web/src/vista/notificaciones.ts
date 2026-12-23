// Panel de notificaciones: lo que espera a la persona.
import { esc } from '../base/texto.ts';
import { quienEsc } from '../dominio/escalaciones.ts';
import { S } from '../dominio/estado.ts';
import { agente, proy, tarea } from '../dominio/tareas.ts';
import type { Escalacion } from '../dominio/tipos.ts';
import { cerrarHuerfanas } from '../servicios/consultas.ts';
import { om } from './chat.ts';
import { tarjetaEsc, tarjetaOk, vacio } from './conversacion.ts';
import { $ } from './dom.ts';
import { boton, fila } from './piezas.ts';
import { ui } from './ui.ts';

export function renderNotif() {
  cerrarHuerfanas();
  const mias = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'vos').sort((a, b) => a.creada - b.creada);
  const ruta = S.esc.filter(x => x.estado === 'abierta' && x.nivel !== 'vos');
  const k = JSON.stringify([
    ui.notif,
    (S.okOrq || []).map(o => o.id + o.estado + o.t).join(),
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
  ib.innerHTML = `${oks.length + planes.length > 1 ? fila([boton({ a: 'okTodo', tip: 'Descartar todos los pedidos y planes del Orquestador sin ejecutarlos' }, `Descartar los ${oks.length + planes.length} del Orquestador`)], 'end') : ''}${oks.map(o => tarjetaOk(o, 'También podés aprobarlo desde el chat: respondé <b>ok</b> o <b>no</b> al mensaje donde te lo pidió.')).join('')}${mias.map(escCard).join('')}${planes.map(om).join('')}${n ? '' : vacio('Nada espera tu OK. Los permisos que piden los agentes, las consultas que sus responsables no resuelven y lo que El Orquestador necesita hacer fuera de esta máquina llegan acá.')}${ruta.length ? `<h3>Subiendo por la cadena</h3>${ruta.map(x => boton({ a: 'abrir', id: x.tareaId, clase: 'ruta' }, `<b>${esc(quienEsc(x))}${x.enRuta ? ', pensando' : ''}</b><span>${esc(x.tipo === 'consulta' ? x.pregunta : '')}</span><small>${esc(tarea(x.tareaId)?.titulo)}</small>`)).join('')}` : ''}`;
}
function escCard(x: Escalacion) {
  const t = tarea(x.tareaId);
  if (!t) return '';
  const p = proy(t.proyectoId);
  return tarjetaEsc(x, boton({ a: 'abrir', id: x.tareaId, clase: 'eh' }, `${esc(agente(t))} · ${esc(p.nombre)} · ${esc(t.titulo)}`));
}
