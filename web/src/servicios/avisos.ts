// Notificaciones de Windows.
import { D } from '../puente/escritorio.ts';

export function avisar(s: string) {
  if (D) D.notification.show({ body: s.slice(0, 300) }).catch(() => {});
}
