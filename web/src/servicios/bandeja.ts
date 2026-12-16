// Íconos del sistema: la bandeja, la barra de tareas y la ventana del chat.
import { icono } from '../base/icono.ts';
import { S, procs } from '../dominio/estado.ts';
import { D } from '../puente/escritorio.ts';

let trayKey = '';
export async function tray() {
  const n = S.esc.filter(x => x.estado === 'abierta' && x.nivel === 'vos').length;
  const k = n + '|' + procs.size;
  if (k === trayKey) return;
  trayKey = k;
  try {
    await D.tray.set({
      icon: icono(32),
      toolTip: `${n} para vos, ${procs.size} trabajando`,
      menu: [
        { label: n ? `${n} esperan tu respuesta` : 'Nada para vos', enabled: false },
        { label: 'Mostrar HiveAgents', click: () => D.window.show() }
      ]
    });
  } catch {}
}
/** Le pone el ícono de la app a la ventana del chat, que el navegador abre por su cuenta. */
export const adoptarVentanaChat = (titulo: string) => D.app.ventanaChat(titulo).catch(() => {});
export const ponerIconoApp = () => D.app.dock.setIcon(icono(256)).catch(() => {});
