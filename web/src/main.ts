import { oir } from './base/bus.ts';
import { icono } from './base/icono.ts';
import { esc } from './base/texto.ts';
import { S } from './dominio/estado.ts';
import { tarea } from './dominio/tareas.ts';
import { alSalir, alTocarAviso, conectar } from './puente/escritorio.ts';
import { cargarTodo } from './servicios/arranque.ts';
import { ponerIconoApp } from './servicios/bandeja.ts';
import { guardar, guardarPendiente } from './servicios/guardado.ts';
import { planificar } from './servicios/planificador.ts';
import { A } from './vista/acciones.ts';
import { escucharAdjuntos } from './vista/adjuntos.ts';
import { aplicarTema, escucharTema } from './vista/ajustes.ts';
import { escucharCita, escucharFormChat, renderChat } from './vista/chat.ts';
import { dlgHecha } from './vista/dialogos.ts';
import { $, toast } from './vista/dom.ts';
import { escucharDivisor, escucharEventos, noPreguntar } from './vista/eventos.ts';
import { escucharGlobos } from './vista/globos.ts';
import { pedirBoard, pedirLog, render } from './vista/pintar.ts';
import { ui } from './vista/ui.ts';
import { cargarCss, chatAparte } from './vista/ventana-chat.ts';

function fatal(m: string) {
  const g = $('#gate');
  g.hidden = false;
  g.innerHTML = '<p><b>No pude arrancar.</b> ' + esc(m) + '</p><button class="pri" data-a="reintentar">Reintentar</button>';
}
async function arrancar() {
  try {
    await arrancar0();
  } catch (e) {
    fatal((e as Error).message);
  }
}
async function arrancar0() {
  $('#gate').hidden = true;
  // Antes de cargar: las tarjetas aparecen enseguida, y lo que la persona abra mientras termina tiene que quedar abierto.
  ui.sel = null;
  await cargarTodo();
  if (S.config.chatAparte) setTimeout(() => chatAparte(true), 800);
  ui.inKey = '';
  ui.dwKey = '';
  guardar();
  render();
  planificar();
}
async function boot() {
  $('#logo').src = icono(64);
  render();
  if (!(await conectar())) return fatal('No encontré el puente con el sistema.');
  alSalir(() => {
    noPreguntar();
    return guardarPendiente();
  });
  alTocarAviso(id => {
    const t = [...S.tareas, ...(S.efimeras || [])].find(t => t.id.startsWith(id));
    if (!t) return;
    A.abrir(t.id);
    render();
  });
  ponerIconoApp();
  arrancar();
}
cargarCss();
escucharTema();
escucharCita();
escucharFormChat();
escucharDivisor();
escucharEventos();
escucharGlobos();
escucharAdjuntos();
oir('estadoCargado', () => {
  if (S.config.chatFr) document.documentElement.style.setProperty('--ch', (S.config.chatFr * 100).toFixed(1) + '%');
  aplicarTema();
});
oir('orqEmpezo', () => {
  ui.verOrq = false;
});
oir('orqAvance', renderChat);
oir('chat', () => {
  ui.chKey = '';
});
oir('tarea', id => {
  if (ui.sel === id) render();
});
oir('repos', id => {
  if (ui.sel !== id) return;
  ui.dwKey = '';
  render();
});
oir('cierrePendiente', (id, f) => {
  const t = tarea(id);
  if (t) dlgHecha(t, f);
});
oir('todo', render);
oir('tablero', pedirBoard);
oir('mensaje', toast);
oir('registro', id => {
  if (ui.sel === id) pedirLog();
});
oir('registroCargado', id => {
  if (ui.sel === id) ui.abajo = true;
  pedirLog();
});
boot();
