// Lo que la persona está mirando: panel abierto, filtros y borradores. No se guarda.

export type Solapa = 'loop' | 'arch' | 'cons' | 'det';
export type Filtro = 'todo' | 'msg' | 'arch' | 'cmd' | 'bloq';
interface Ui {
  /** Tarea abierta en el detalle. */
  sel: string | null;
  notif: boolean;
  resumen: boolean;
  solapa: Solapa;
  filtro: Filtro;
  /** Cuántas entradas de la actividad se dibujan. */
  limite: number;
  /** Al redibujar la actividad, ir al final. */
  abajo: boolean;
  /** Proyecto por el que se filtra el tablero. */
  proyecto: string | null;
  /** Tarea que espera el segundo clic para quitarse, o "loop:", "flujo:" o "desde:" y la tarea si es para cortar su loop o su workflow, o para rehacer desde un paso. */
  quitarArm: string | null;
  /** Tarea del diálogo de cierre. */
  cerrando: string | null;
  cita: { id: string; txt: string; esc: string | null } | null;
  /** Texto seleccionado en un mensaje del Orquestador, para citarlo. */
  seleccion: { id: string; txt: string } | null;
  verOrq: boolean;
  /** Desplegables abiertos en la actividad y mensajes con sus pasos a la vista. */
  abiertos: Set<string>;
  trazas: Set<string>;
  /** Ventana aparte del chat. */
  chatWin: Window | null;
  /** Lo último dibujado en notificaciones, cabecera del detalle y chat: si no cambió, no se redibuja. */
  inKey: string;
  dwKey: string;
  chKey: string;
}
export const ui: Ui = {
  sel: null,
  notif: false,
  resumen: false,
  solapa: 'arch',
  filtro: 'todo',
  limite: 250,
  abajo: false,
  proyecto: null,
  quitarArm: null,
  cerrando: null,
  cita: null,
  seleccion: null,
  verOrq: false,
  abiertos: new Set(),
  trazas: new Set(),
  chatWin: null,
  inKey: '',
  dwKey: '',
  chKey: ''
};
/** La ventana del chat, si está abierta. */
export const ventanaChat = () => (ui.chatWin && !ui.chatWin.closed ? ui.chatWin : null);
