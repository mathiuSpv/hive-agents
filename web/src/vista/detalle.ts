// Detalle de una tarea: cabecera, mensaje y panel abierto.
import { esc } from '../base/texto.ts';
import { COLS, COM_TXT } from '../dominio/constantes.ts';
import { nomRevisor } from '../dominio/revisores.ts';
import { efimera } from '../dominio/efimeras.ts';
import { escDe } from '../dominio/escalaciones.ts';
import { S, roles, vivos } from '../dominio/estado.ts';
import { col, estadoTxt, teToca } from '../dominio/tablero.ts';
import { flujoVivo } from '../dominio/flujo.ts';
import { enEspera, loopVivo } from '../dominio/loop.ts';
import { agente, archivos, equipoDe, pasoDe, proy, sinMensajes, tarea } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { reposDe } from '../servicios/repos.ts';
import { actividad, soloAvisos } from './actividad.ts';
import { alFinal } from './conversacion.ts';
import { ICO } from './dibujos.ts';
import { $, revBaj } from './dom.ts';
import { pintarEfi } from './efimeras.ts';
import { claveFlujo, flujoHtml, pasosHtml } from './flujos.ts';
import { claveLoop, loopHtml, loopPanel } from './loops.ts';
import { cadena, consultas, decPanel, detalles, metricas, tablaArch } from './resumen.ts';
import { barra, boton, cabeza, chipId, error, ib, quitar } from './piezas.ts';
import { phSug } from './sugerencias.ts';
import { ui, type Solapa } from './ui.ts';

/** El botón de cada estado. */
const ACC: Partial<Record<Tarea['estado'], (id: string) => string>> = {
  nueva: id => ib('iniciar', id, 'Iniciar', '▶', 'pri'),
  encola: id => ib('sacar', id, 'Sacar de la cola', '⏏'),
  curso: id => ib('detener', id, 'Detener', '⏹'),
  interrumpida: id => ib('reanudar', id, 'Reanudar', '▶', 'pri'),
  revisar: id => ib('hecha', id, 'Marcar hecha', '✓', 'pri'),
  hecha: id => ib('reabrir', id, 'Reabrir', '↺')
};
function acciones(t: Tarea) {
  // Entre vueltas, un loop se maneja desde su franja. Un workflow y sus pasos, desde la lista de pasos.
  const paso = pasoDe(t),
    b = !((loopVivo(t) || flujoVivo(t) || paso) && t.estado !== 'curso') && ACC[t.estado];
  return (b ? b(t.id) : '') + ib('resumen', t.id, ui.resumen ? 'Cerrar resumen' : 'Resumen', ui.resumen ? '✕' : '📊') + (paso ? '' : quitar(t.id));
}
function cabecera(t: Tarea) {
  const c = col(t),
    i = COLS.findIndex(q => q[0] === c);
  const paso = pasoDe(t);
  const al = (t.estado === 'interrumpida' && !loopVivo(t) && (!paso || paso.estado === 'fallo')) || flujoVivo(t)?.estado === 'detenido' || (t.estado === 'esperando' && teToca(t));
  const p = proy(t.proyectoId),
    R = reposDe(t),
    dedicado = t.rol && t.rol !== 'general',
    mod = t.modelo || S.config.mEmp;
  return `${cabeza(p.nombre + ' - ' + t.titulo, t.proyectoId, p.nombre, t.titulo)}<div class="chips">${t.sesion ? chipId(t.sesion, 'Sesión ' + t.sesion.slice(0, 8), 'Sesión de Claude Code de este agente: ' + t.sesion) : t.flujo ? '<span class="chip" title="Trabajan sus pasos: cada uno tiene su sesión">Workflow</span>' : `<span class="chip" title="Todavía no arrancó: la sesión se crea en el primer turno">Sin sesión</span>`}${R.map(r => `<span class="chip repo" title="Repositorio ${esc(r.repo)} · branch ${esc(r.rama)}">${esc(r.repo)} - ${esc(r.rama)}</span>`).join('')}${t.ticket ? `<span class="chip">Ticket ${esc(t.ticket)}</span>` : ''}</div>
  ${t.flujo && !t.sesion ? '' : `<div class="crew"><div class="cw"><i>${ICO.cpu}</i><div><span>Modelo desplegado</span><b>${esc(mod[0]!.toUpperCase() + mod.slice(1))}</b><small>${esc(t.modeloReal || (t.modelo ? 'Elegido para esta tarea' : 'Por defecto de Ajustes'))}</small></div></div><div class="cw"><i>${ICO.emp}</i><div><span>Agente</span><b>${esc(agente(t))}</b>${dedicado ? '' : '<small>Claude Code estándar, sin agente especial</small>'}</div>${dedicado ? boton({ a: 'credencial', id: t.id, suelto: true, clase: 'cred', tip: 'Credencial: definición del agente', aria: 'Credencial del agente' }, '🪪') : ''}</div></div>`}
  ${loopHtml(t)}${flujoHtml(t)}${equipoHtml(t)}${comiteHtml(t)}<div class="bt">${acciones(t)}</div>
  ${barra(COLS.map(q => q[1]), i, estadoTxt(t), al)}`;
}
export function renderDrawer() {
  const e = efimera(ui.sel);
  if (e) return pintarEfi(e);
  $('#dwf').hidden = false;
  const t = ui.sel && tarea(ui.sel);
  const dw = $('#dw');
  dw.hidden = !t;
  if (!t) $('#dws').hidden = true;
  $('#veil').hidden = !t && !ui.notif;
  if (!t) return;
  const x = escDe(t.id);
  const k = JSON.stringify([
    t.id,
    t.estado,
    t.error,
    t.sesion,
    t.rama,
    t.modelo,
    t.modeloReal,
    ui.quitarArm,
    ui.resumen,
    x?.nivel,
    S.proyectos.length,
    roles.length,
    equipoDe(t).map(u => u.id + u.estado + u.nombre),
    t.comite?.estado,
    t.comite?.ronda,
    claveLoop(t),
    claveFlujo(t)
  ]);
  if (k !== ui.dwKey) {
    ui.dwKey = k;
    $('#dwh').innerHTML = cabecera(t);
  }
  // A un loop se le puede escribir también entre vueltas.
  const l = loopVivo(t)?.vuelta ? loopVivo(t) : undefined,
    noVa = sinMensajes(t),
    paso = pasoDe(t),
    sinSesion = !t.sesion && !l && !((t.loop || t.flujo) && t.estado === 'revisar') && paso?.estado !== 'fallo',
    ok = !noVa && !sinSesion && (t.estado !== 'curso' && (t.estado !== 'encola' || enEspera(t)));
  $('#msg').disabled = !ok;
  $('#send').disabled = !ok;
  $('#msg').placeholder =
    noVa
      ? noVa
      : t.sugerencia && t.sesion && t.estado !== 'curso'
      ? phSug(t.sugerencia)
      : sinSesion
        ? 'Disponible cuando la tarea arranque'
        : t.estado === 'curso'
          ? 'Trabajando: escribile cuando termine el turno'
          : x
            ? 'Tu respuesta cierra la consulta abierta y la tarea sigue'
            : l && (t.estado === 'interrumpida' || enEspera(t))
              ? l.estado === 'pausado' ? 'Lo recibe cuando reanudes el loop' : 'Lo recibe en la próxima vuelta'
            : paso && t.estado === 'interrumpida'
              ? `Lo recibe cuando ${paso.estado === 'fallo' ? 'lo reintentes' : 'reanudes el workflow'}`
            : t.estado === 'revisar'
              ? 'Pedí cambios o indicá el próximo paso'
              : 'Mensaje para el empleado';
  renderLog();
}
export function renderLog() {
  const e = efimera(ui.sel);
  if (e) return pintarEfi(e);
  const t = ui.sel && tarea(ui.sel);
  if (!t) return;
  const b = $('#dwb');
  const cerca = alFinal(b);
  const nF = archivos(t).length,
    nQ = S.esc.filter(e => e.tareaId === t.id).length;
  $('#dwv').innerHTML = error(t.error);
  // Un workflow tiene actividad propia solo si después de los pasos abrió una sesión.
  $('#dwt').innerHTML = (t.flujo ? pasosHtml(t) : '') + (t.flujo && !vivos.get(t.id)?.length ? soloAvisos(t) : actividad(t));
  const ds = $('#dws');
  ds.hidden = !ui.resumen;
  $('#dw').classList.toggle('res', ui.resumen);
  if (ui.resumen) {
    const ss = ds.scrollTop;
    const solapa = ui.solapa === 'loop' && !t.loop ? 'arch' : ui.solapa;
    const tabs: (readonly [Solapa, string, number | ''])[] = [...(t.loop ? [['loop', 'Loop', t.loop.hist.length] as const] : []), ['arch', 'Archivos', nF], ['cons', 'Consultas', nQ], ['det', 'Detalles', '']];
    ds.innerHTML = `<header><h2>Resumen · ${esc(agente(t))}</h2>${boton({ a: 'resumen', clase: 'x', aria: 'Cerrar resumen' }, '×')}</header><div class="vis">${cadena(t)}${metricas(t)}</div><nav class="rtabs" role="tablist">${tabs.map(([k, n, c]) => boton({ a: 'tabR', id: k, clase: solapa === k ? 'on' : '', attrs: `role="tab" aria-selected="${solapa === k}"` }, n + (c !== '' ? `<span>${c}</span>` : ''))).join('')}</nav><div class="rcont">${solapa === 'loop' ? loopPanel(t) : solapa === 'arch' ? tablaArch(t) : solapa === 'cons' ? consultas(t) : detalles(t) + decPanel(t)}</div>`;
    ds.scrollTop = ss;
  }
  if (ui.abajo) {
    ui.abajo = false;
    b.scrollTop = b.scrollHeight;
  } else if (cerca) b.scrollTop = b.scrollHeight;
  revBaj();
}
function equipoHtml(t: Tarea) {
  const M = equipoDe(t);
  if (!M.length) return '';
  const lid = M[0];
  return `<div class="eqp"><span>Equipo de ${esc(lid.nombre || 'su responsable')}:</span>${M.map(u => boton({ a: 'abrir', id: u.id, suelto: true, clase: 'eqm' + (u.id === t.id ? ' yo' : ''), tip: (u.rol || 'general') + ': ' + u.titulo }, `${esc(u.nombre || 'Empleado')}${u === lid ? ' (responsable)' : ''} · ${esc(estadoTxt(u))}`)).join('')}</div>`;
}
function comiteHtml(t: Tarea) {
  const c = t.comite;
  if (!c || c.estado === 'sin cambios' || c.estado === 'aprobado') return '';
  return `<div class="eqp"><span>🐝 Comité (ronda ${c.ronda}): ${esc(COM_TXT[c.estado] || c.estado)}</span>${(c.votos || []).map(v => `<span class="eqm${v.aprueba === false ? ' no' : ''}" title="${esc(v.hallazgos.join('\n') || 'Sin hallazgos')}">${esc(nomRevisor(v.sector, S.proyectos.find(p => p.id === t.proyectoId)))} ${v.aprueba === true ? '✅' : v.aprueba === false ? '❌' : '—'}</span>`).join('')}</div>`;
}
