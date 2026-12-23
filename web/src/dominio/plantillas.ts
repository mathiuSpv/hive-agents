// Planes de workflow guardados para repetirlos, en el mismo proyecto o en otro.
import { uid } from '../base/texto.ts';
import { S } from './estado.ts';
import { planDe } from './flujo.ts';
import { buscarId } from './tareas.ts';
import type { Plantilla, Tarea } from './tipos.ts';

const llano = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
const porNombre = (v: unknown) => S.plantillas?.find(p => p.nombre.toLowerCase() === llano(v).toLowerCase());
/** Por id, entero o cortado, o por nombre. */
export const plantilla = (v: unknown): Plantilla | undefined => buscarId(S.plantillas || [], v) || porNombre(v);
/** Guarda el plan aprobado, sin nada de lo que pasó al correrlo. Devuelve '' o por qué no se pudo. */
export function guardarPlantilla(t: Tarea, nombre: unknown) {
  if (!t.flujo) return 'Esa tarea no es un workflow.';
  const n = llano(nombre).slice(0, 80);
  if (!n) return 'Falta el nombre.';
  if (porNombre(n)) return `Ya hay una plantilla "${n}": borrala primero o usá otro nombre.`;
  (S.plantillas ||= []).push({ id: uid(), nombre: n, objetivo: t.detalle, pasos: planDe(t.flujo) });
  return '';
}
export function borrarPlantilla(v: unknown) {
  const p = plantilla(v);
  if (!p) return 'No existe esa plantilla.';
  S.plantillas = S.plantillas!.filter(x => x !== p);
  return '';
}
