// Diálogos de cierre de una tarea y de datos del agente.
import { esc } from '../base/texto.ts';
import { feed } from '../dominio/chat.ts';
import { roles } from '../dominio/estado.ts';
import { agente, encolar, tarea } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { marcarHecha, pendGit, type Pendiente } from '../servicios/cierre.ts';
import { guardar } from '../servicios/guardado.ts';
import { planificar } from '../servicios/planificador.ts';
import { $, toast } from './dom.ts';
import { render } from './pintar.ts';
import { ui } from './ui.ts';

export async function pedirHecha(t: Tarea) {
  toast('Reviso git de "' + t.titulo + '"…');
  const f = await pendGit(t);
  if (!f?.items.length) {
    marcarHecha(t);
    return;
  }
  dlgHecha(t, f);
}
export function dlgHecha(t: Tarea, f: Pick<Pendiente, 'items' | 'det' | 'rama'>) {
  ui.cerrando = t.id;
  abrirDlg(
    'hecha',
    `<h2>Falta cerrar el trabajo</h2><p><b>${esc(t.titulo)}</b>${f.rama ? ` · rama <code>${esc(f.rama)}</code>` : ''}</p>
  <p>Pendiente: ${esc(f.det.join(', '))}.</p><p class="hint">Si elegís cerrarlo, ${esc(agente(t))} commitea, pushea y arma el PR, y la tarea queda hecha cuando ya no falte nada.</p>
  <div class="bt end"><button type="button" data-a="cerrarDlg">Cancelar</button><button type="button" data-a="hechaIgual">Marcar hecha igual</button><button class="pri">${esc(f.items.join(', ').replace(/^./, c => c.toUpperCase()))}</button></div>`
  );
}
export function modalCred(t: Tarea) {
  const ag = roles.find(r => r.n === t.rol);
  abrirDlg(
    'cred',
    `<h2>🪪 ${esc(agente(t))}</h2><p class="credd">${esc(ag?.d || 'Agente de ~/.claude/agents, sin descripción.')}</p>
  <div class="bt end"><button type="button" data-a="cerrarDlg">Cerrar</button></div>`
  );
}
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
  t.cierre = true;
  t.sugerencia = null;
  t.comite = null;
  encolar(
    t,
    'La persona quiere cerrar este trabajo: commiteá los cambios con un mensaje claro, pusheá la rama y armá el PR hacia la rama base del repo, siguiendo las convenciones del proyecto. Si estás en la rama base, solo commit y push. Al terminar, pasá el link del PR.'
  );
  feed(t, 'on', 'Cerrando: commit, push y PR.');
  guardar();
  render();
  planificar();
}
