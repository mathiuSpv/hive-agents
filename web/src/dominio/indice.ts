// Documentos que se guardan en el índice del historial.
import { tituloEfi } from './efimeras.ts';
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
  titulo: tituloEfi(x),
  pedido: x.pedido.slice(0, 4000),
  resumen: (x.resultado || '').slice(0, 4000),
  // Se muestra a los agentes junto al título: así no la toman por una tarea hecha.
  estado: 'Ephemeral task',
  origen: 'ephemeral',
  creada: x.creada,
  act: x.act
});
