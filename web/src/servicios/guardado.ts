// Guardado diferido del estado, actividad de cada tarea e índice del historial.
import { emitir } from '../base/bus.ts';
import { enLinux } from '../base/sistema.ts';
import { S, vivos } from '../dominio/estado.ts';
import { entradas } from '../dominio/eventos.ts';
import { docEfi, docIdx } from '../dominio/indice.ts';
import type { Contexto, Entrada, Tarea } from '../dominio/tipos.ts';
import type { InfoUso, Marca } from '../base/eventos.ts';
import type { DocIndice } from '../puente/contrato.ts';
import { D } from '../puente/escritorio.ts';
import { anotarLinea, escribirEstado, leerRegistro, volcarRegistros, volcarYa } from '../puente/persistencia.ts';

const cargados = new Set<string>();
const idxVisto = new Map<string, string | number>();
let idxT: ReturnType<typeof setTimeout> | undefined;
export function idxSync(todo: boolean) {
  if (!D?.idx) return;
  const L: DocIndice[] = [];
  for (const t of S.tareas) {
    const k = t.estado + '|' + (t.act || 0) + '|' + String(t.final || '').length + '|' + (t.titulo || '');
    if (todo || idxVisto.get(t.id) !== k) {
      idxVisto.set(t.id, k);
      L.push(docIdx(t));
    }
  }
  for (const x of S.efimeras || [])
    if (x.estado === 'revisar' && (todo || idxVisto.get(x.id) !== x.act)) {
      idxVisto.set(x.id, x.act);
      L.push(docEfi(x));
    }
  if (L.length) D.idx.sync(L).catch(() => {});
}
let gt: ReturnType<typeof setTimeout> | undefined;
let guardando = Promise.resolve(),
  escribiendo = 0;
async function guardarAhora() {
  gt = undefined;
  escribiendo++;
  try {
    await escribirEstado(S);
  } catch (e) {
    emitir('mensaje', 'No pude guardar el estado: ' + (e as Error).message);
  } finally {
    escribiendo--;
  }
}
export function guardar() {
  clearTimeout(idxT);
  idxT = setTimeout(() => idxSync(false), 4000);
  clearTimeout(gt);
  // En Linux cerrar la ventana corta todo: lo que espera su turno se perdería.
  gt = setTimeout(
    () => {
      guardando = guardarAhora();
    },
    enLinux() ? 0 : 300
  );
}
/** Antes de salir: escribe lo que estaba esperando su turno. Sin nada pendiente no toca state.json. */
export async function guardarPendiente() {
  if (gt) {
    clearTimeout(gt);
    guardando = guardarAhora();
  }
  await Promise.all([guardando, volcarRegistros()]);
}
/** Con la página yéndose: lo último que dijeron los agentes. */
export const alIrse = volcarYa;
/** Hay cambios que todavía no están en el disco. */
export const sinGuardar = () => !!gt || escribiendo > 0;
export function push(id: string, e: Entrada) {
  let v = vivos.get(id);
  if (!v) vivos.set(id, (v = []));
  v.push(e);
  if (v.length > 600) v.splice(0, v.length - 600);
  emitir('registro', id);
  emitir('tablero');
}
export function marca(t: Tarea, k: Marca, s: string) {
  const ts = Date.now();
  anotarLinea(t.id, JSON.stringify({ type: 'gestos', k, s, t: ts }));
  push(t.id, { k, s, t: ts });
}
export function setUsage(i?: InfoUso) {
  const w = i?.unifiedWindows;
  if (!w) return;
  S.uso = {
    h5: w.five_hour?.utilization,
    d7: w.seven_day?.utilization,
    r5: w.five_hour?.resetsAt ? w.five_hour.resetsAt * 1000 : null,
    r7: w.seven_day?.resetsAt ? w.seven_day.resetsAt * 1000 : null,
    t: Date.now()
  };
  emitir('tablero');
}
export async function cargarLog(t: Tarea) {
  if (cargados.has(t.id)) return;
  cargados.add(t.id);
  await volcarRegistros();
  try {
    const s = await leerRegistro(t.id);
    const cx: Contexto = { tools: {}, by: {} },
      v: Entrada[] = [];
    for (const l of s.split('\n')) {
      if (!l.trim()) continue;
      try {
        v.push(...entradas(JSON.parse(l), cx));
      } catch {}
    }
    vivos.set(t.id, v.slice(-600));
  } catch {}
  emitir('registroCargado', t.id);
  emitir('tablero');
}
