// Diálogos de cierre de una tarea y de datos del agente.
import { esc } from '../base/texto.ts';
import { feed } from '../dominio/chat.ts';
import { entDe } from '../dominio/entornos.ts';
import { rolesDe } from '../dominio/estado.ts';
import { agente, escribirle, tarea } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { cerrar, type Pendiente } from '../servicios/cierre.ts';
import { guardar } from '../servicios/guardado.ts';
import { planificar } from '../servicios/planificador.ts';
import { $, toast } from './dom.ts';
import { boton, fila } from './piezas.ts';
import { render } from './pintar.ts';
import { ui } from './ui.ts';

/** Si falta algo, la pregunta llega por el aviso cierrePendiente. */
export async function pedirHecha(t: Tarea) {
  toast('Reviso git de "' + t.titulo + '"…');
  await cerrar(t).catch(e => toast((e as Error).message));
}
export function dlgHecha(t: Tarea, f: Pendiente) {
  ui.cerrando = t.id;
  const igual = boton({ a: 'hechaIgual', suelto: true }, 'Marcar hecha igual');
  if (f.falla) {
    abrirDlg(
      'hechaSinGit',
      `<h2>No pude revisar git</h2><p><b>${esc(t.titulo)}</b></p>
  <p>${esc(f.falla)}</p><p class="hint">No sé si falta commit, push o PR. Revisalo antes de marcarla hecha.</p>
  ${pieDlg('Cancelar', igual, 'Reintentar')}`
    );
    return;
  }
  abrirDlg(
    'hecha',
    `<h2>Falta cerrar el trabajo</h2><p><b>${esc(t.titulo)}</b>${f.rama ? ` · rama <code>${esc(f.rama)}</code>` : ''}</p>
  <p>Pendiente: ${esc(f.det.join(', '))}.</p><p class="hint">Si elegís cerrarlo, ${esc(agente(t))} commitea, pushea y arma el PR, y la tarea queda hecha cuando ya no falte nada.</p>
  ${pieDlg('Cancelar', igual, esc(f.items.join(', ').replace(/^./, c => c.toUpperCase())))}`
  );
}
export function reintentarHecha() {
  const t = tarea(ui.cerrando);
  cerrarDlg();
  if (t) pedirHecha(t);
}
export function modalCred(t: Tarea) {
  const ag = rolesDe(entDe(t)).find(r => r.n === t.rol);
  abrirDlg(
    'cred',
    `<h2>🪪 ${esc(agente(t))}</h2><p class="credd">${esc(ag?.d || 'Agente de ~/.claude/agents, sin descripción.')}</p>
  ${pieDlg('Cerrar')}`
  );
}
/** Los botones de abajo de un diálogo: el que lo cierra, los del medio (HTML) y el que envía el formulario (HTML). */
export const pieDlg = (cerrar: string, medio = '', enviar = '') => fila([boton({ a: 'cerrarDlg', suelto: true }, cerrar), medio, enviar && `<button class="pri">${enviar}</button>`], 'end');
export function abrirDlg(k: string, h: string) {
  $('#dlg').dataset.k = k;
  $('#dlgf').innerHTML = h;
  if (!$('#dlg').open) $('#dlg').showModal();
}
export const cerrarDlg = () => $('#dlg').close();
export function pedirCierre() {
  const t = tarea(ui.cerrando);
  cerrarDlg();
  if (!t) return;
  t.sugerencia = null;
  t.comite = null;
  escribirle(
    t,
    'La persona quiere cerrar este trabajo: commiteá los cambios con un mensaje claro, pusheá la rama y armá el PR hacia la rama base del repo, siguiendo las convenciones del proyecto. Si estás en la rama base, solo commit y push. Al terminar, pasá el link del PR.'
  );
  t.cierre = true;
  feed(t, 'on', 'Cerrando: commit, push y PR.');
  guardar();
  render();
  planificar();
}
