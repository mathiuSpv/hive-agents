// Mensajes que HiveAgents deja en el chat y novedades que lee el Orquestador.
import { uid } from '../base/texto.ts';
import { S } from './estado.ts';
import type { Mensaje, Novedad, Tarea } from './tipos.ts';

export function chatSis(txt: string, extra?: Partial<Mensaje>) {
  const m: Mensaje = { id: uid(), rol: 'orq', texto: txt, acciones: [], estado: 'info', auto: true, t: Date.now(), ...extra };
  (S.orqHist || (S.orqHist = [])).push(m);
  return m;
}
export function feed(t: Pick<Tarea, 'id'>, k: Novedad['k'], s: unknown) {
  (S.feed || (S.feed = [])).push({ t: Date.now(), id: t.id, k, s: String(s || '').slice(0, 600) });
  if (S.feed.length > 400) S.feed.splice(0, S.feed.length - 400);
}
