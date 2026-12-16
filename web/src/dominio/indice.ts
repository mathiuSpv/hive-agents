// Documentos que se guardan en el índice del historial.
import { proy } from './tareas.ts';
import type { Efimera, Tarea } from './tipos.ts';

export const docIdx = (t: Tarea) => ({
  id: t.id,
  proyecto: proy(t.proyectoId)?.nombre || '',
  proyectoId: t.proyectoId || '',
  titulo: t.titulo || '',
  pedido: String(t.detalle || '').slice(0, 4000),
  resumen: String(t.final || '').slice(0, 4000),
  ticket: t.ticket || '',
  rama: t.rama || '',
  agente: t.nombre || '',
  rol: t.rol || '',
  estado: t.estado || '',
  origen: t.origen || '',
  jefeId: t.jefeId || '',
  creada: t.creada || 0,
  act: t.act || 0
});
export const docEfi = (x: Efimera) => ({
  id: x.id,
  proyecto: x.proyectoId ? proy(x.proyectoId)?.nombre || '' : '',
  proyectoId: x.proyectoId || '',
  titulo: String(x.pedido).slice(0, 140),
  pedido: String(x.pedido),
  resumen: String(x.resultado).slice(0, 4000),
  estado: 'hecha',
  origen: 'ephemeral',
  creada: x.t || 0,
  act: x.t || 0
});
