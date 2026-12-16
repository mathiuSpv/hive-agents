// Ephemeral tasks: pedidos cortos de solo lectura. Viven en S.efimeras, aparte de S.tareas, así el comité, git, la cola,
// los límites y los contadores de tareas no las ven.
import { uid } from '../base/texto.ts';
import { rel } from '../base/tiempo.ts';
import { S } from './estado.ts';
import { buscarId, proy } from './tareas.ts';
import type { Columna, Efimera } from './tipos.ts';

export const efimera = (id: unknown) => buscarId(S.efimeras || [], id);
export const enMarcha = (e: Efimera) => e.estado === 'nueva' || e.estado === 'curso';
/** El pedido en una línea. */
export const tituloEfi = (e: Pick<Efimera, 'pedido'>, n = 140) => {
  const s = e.pedido.replace(/\s+/g, ' ').trim();
  return s.length > n ? s.slice(0, n) + '…' : s;
};
/** Las que fallaron o se cortaron vuelven a Por hacer: nadie está trabajando en ellas. */
export const colEfi = (e: Efimera): Exclude<Columna, 'hecha'> =>
  e.estado === 'curso' ? 'trabajando' : e.estado === 'revisar' ? 'revisar' : 'porhacer';
export const ESTADO_EFI: Record<Efimera['estado'], string> = {
  nueva: 'Arrancando',
  curso: 'Trabajando',
  revisar: 'Para revisar',
  interrumpida: 'Sin terminar'
};

const CORTADA = '\n\n⏳ Trabajando…';
/** Al abrir la app: corta las que estaban corriendo y pasa a tarjetas las del formato anterior (efiRec). */
export function retomarEfimeras() {
  for (const e of S.efimeras || [])
    if (enMarcha(e)) {
      e.estado = 'interrumpida';
      e.error = 'Se cortó al cerrar HiveAgents.';
    }
  for (const x of S.efiRec || []) {
    if (!x?.pedido || efimera(x.id)) continue;
    const texto = String(x.resultado || ''),
      fallo = /^No terminó: ([\s\S]*)/.exec(texto)?.[1],
      t = x.t || Date.now();
    (S.efimeras ||= []).push({
      id: x.id || uid(),
      proyectoId: x.proyectoId || '',
      pedido: String(x.pedido),
      creada: t,
      act: t,
      ...(fallo == null ? { estado: 'revisar', resultado: texto } : { estado: 'interrumpida', error: fallo })
    });
  }
  delete S.efiRec;
  // Antes el chat mostraba el avance y el resultado en el mismo mensaje: si se cortó, quedó esperando para siempre.
  for (const m of S.orqHist || [])
    if (m.efi && m.texto.endsWith(CORTADA)) {
      m.texto = m.texto.slice(0, -CORTADA.length) + '\n\nSe cortó al cerrar HiveAgents. Si todavía hace falta, pedila de nuevo.';
      delete m.efi;
    }
}

/** Cuántos caracteres de resultados van en cada turno del Orquestador. Lo que no entra lo pide con leer_ephemeral. */
const PRESUPUESTO = 8000;
/** Lo que ve el Orquestador, de la más nueva a la más vieja. */
export function efisOrq() {
  let queda = PRESUPUESTO;
  return [...(S.efimeras || [])]
    .sort((a, b) => b.act - a.act)
    .map(e => {
      const r = e.resultado || '',
        entero = r.length <= queda;
      if (entero) queda -= r.length;
      return {
        id: e.id,
        proyecto: e.proyectoId ? proy(e.proyectoId).nombre : undefined,
        pedido: tituloEfi(e, 300),
        estado: ESTADO_EFI[e.estado],
        motivo: e.error,
        resultado: entero ? r || undefined : r.slice(0, 200) + '…',
        resultado_recortado: entero ? undefined : `sí, son ${r.length} caracteres: pedilo con leer_ephemeral`,
        cuando: rel(e.act)
      };
    });
}
