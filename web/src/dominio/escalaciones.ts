// Consultas y permisos de los agentes: dónde está cada una, cuáles son críticas y cómo se muestran en el chat.
import { chatSis } from './chat.ts';
import { CATS, DEF_CRIT, NIVEL } from './constantes.ts';
import { S } from './estado.ts';
import { descItem } from './eventos.ts';
import { agente, proy, tarea } from './tareas.ts';
import type { Consulta, Escalacion, Nivel, Tarea } from './tipos.ts';

export const escId = (id: unknown) => S.esc.find(x => x.id === id);
export const escDe = (id: string) => S.esc.find(x => x.tareaId === id && x.estado === 'abierta');
/** Preguntó algo o pidió un login, y todavía no le contestaron. */
export const esperaRespuesta = (id: string) => !!escDe(id) || (S.logins || []).some(l => l.estado === 'abierta' && l.tareas.includes(id));
/** Pregunta de una consulta; los permisos no tienen. */
export const preguntaDe = (id: unknown) => {
  const x = escId(id);
  return x?.tipo === 'consulta' ? x.pregunta : undefined;
};
export const nomNivel = (n: Nivel, quien?: string) => (n === 'jefe' ? quien || 'Responsable' : NIVEL[n] || n);
export const quienEsc = (x: Escalacion) =>
  x.nivel === 'vos'
    ? 'Espera tu respuesta'
    : x.nivel === 'chad'
      ? 'Con el Orquestador'
      : x.nivel === 'panel'
        ? 'Con el panel'
        : 'Con ' + (tarea(x.con)?.nombre || 'su responsable');
/** La consulta que espera la respuesta de ese responsable; el id puede venir cortado. */
export function escDeJefe(t: Tarea, id: unknown) {
  const i = String(id || '').trim();
  if (i.length < 6) return null;
  return S.esc.find(
    (x): x is Consulta => x.tipo === 'consulta' && x.estado === 'abierta' && x.nivel === 'jefe' && x.con === t.id && x.id.startsWith(i)
  );
}
/** Aviso para quien decide: el pedido puede haber quedado viejo. '' si el agente no hizo nada después del bloqueo. */
export const avisoSiguio = (x: Escalacion) =>
  x.tipo === 'permiso' && x.siguio
    ? `Después del bloqueo el agente siguió trabajando (${x.siguio} ${x.siguio === 1 ? 'acción' : 'acciones'}): puede haberlo resuelto por otra vía. Fijate qué dijo antes de aprobar, para no repetirlo.`
    : '';
export function chatEsc(x: Escalacion) {
  const t = tarea(x.tareaId);
  if (!t) return;
  const p = proy(t.proyectoId);
  const txt =
    x.tipo === 'permiso'
      ? '**' +
        agente(t) +
        '** necesita tu OK (' +
        p.nombre +
        ' · ' +
        t.titulo +
        ') para:\n' +
        x.items.map(i => '- ' + descItem(i)).join('\n') +
        (x.siguio ? '\n\n⚠️ ' + avisoSiguio(x) : '') +
        '\n\n¿Lo apruebo?'
      : (x.critica ? '⚠️ **Crítica** (' + x.critica + ') · ' : '') +
        '**' +
        agente(t) +
        '** pregunta (' +
        p.nombre +
        ' · ' +
        t.titulo +
        '):\n' +
        x.pregunta +
        (x.opciones?.length ? '\n\n' + x.opciones.map(o => '- ' + o).join('\n') : '') +
        (x.votos?.length ? '\n\n' + txtVotos(x) : '') +
        '\n\nRespondeme acá y se lo paso.';
  chatSis(txt, { esc: x.id });
}
export const critCats = () => (Array.isArray(S.config.criticas?.cats) ? S.config.criticas.cats : DEF_CRIT);
export function motivoCritica(x: Pick<Consulta, 'pregunta' | 'contexto' | 'opciones' | 'categoria'>) {
  if (x.categoria && critCats().includes(x.categoria)) return CATS[x.categoria];
  const txt = [x.pregunta, x.contexto, ...(x.opciones || [])].join('\n');
  for (const l of String(S.config.criticas?.re || '')
    .split('\n')
    .map(s => s.trim())
    .filter(Boolean)) {
    try {
      if (new RegExp(l, 'i').test(txt)) return 'coincide con "' + l + '"';
    } catch {}
  }
  return '';
}
export function txtVotos(x: Escalacion) {
  const V = x.votos || [];
  return (
    'Panel: ' +
    V.map(v => '\n- **' + v.rol + '** (' + v.modelo + '): ' + (v.voto == null ? 'se abstuvo' : v.voto) + (v.motivo ? ' · ' + v.motivo : '')).join('')
  );
}
export function cerrarEsc(x: Escalacion, texto: string, por: string) {
  x.estado = 'resuelta';
  x.respuesta = texto;
  x.por = por;
  x.cerrada = Date.now();
}
