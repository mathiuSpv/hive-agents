// Notificaciones del sistema.
import { D } from '../puente/escritorio.ts';

/** Con tareaId, al hacer clic en la notificación se abre esa tarea. */
export function avisar(s: string, tareaId = '') {
  if (D) D.notification.show({ body: s.slice(0, 300), tareaId }).catch(() => {});
}
