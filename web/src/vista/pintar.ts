// Redibuja como mucho una vez por cuadro: todo, solo el tablero o solo la actividad.
import { renderChat } from './chat.ts';
import { renderNotif } from './notificaciones.ts';
import { renderDrawer, renderLog } from './detalle.ts';
import { renderAviso, renderBoard, renderTop } from './tablero.ts';

let rq = 0;
const R = { all: 0, board: 0, log: 0 };
function pedir(k: keyof typeof R) {
  R[k] = 1;
  if (!rq)
    rq = requestAnimationFrame(() => {
      rq = 0;
      if (R.all) {
        renderTop();
        renderAviso();
        renderBoard();
        renderChat();
        renderNotif();
        renderDrawer();
      } else {
        if (R.board) {
          renderTop();
          renderBoard();
        }
        if (R.log) renderLog();
      }
      R.all = R.board = R.log = 0;
    });
}
export const render = () => pedir('all');
export const pedirBoard = () => pedir('board');
export const pedirLog = () => pedir('log');
