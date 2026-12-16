// Trabajos ya hechos que se parecen a uno nuevo.
import { fecha } from '../base/tiempo.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';

export async function notaRelacionadas(t: Pick<Tarea, 'id' | 'proyectoId' | 'titulo' | 'detalle' | 'ticket'>, equipo: Tarea[] = []) {
  if (!D?.idx) return '';
  try {
    const R = await D.idx.rel({
      id: t.id,
      proyectoId: t.proyectoId || '',
      ticket: t.ticket || '',
      texto: (t.titulo || '') + '\n' + (t.detalle || ''),
      excluir: equipo.map(u => u.id),
      limite: 5
    });
    if (!R?.length) return '';
    return (
      '\n\n(Trabajos relacionados que ya se hicieron en HiveAgents, por si te sirven:' +
      R.map(
        r =>
          `\n- ${r.proyecto ? '[' + r.proyecto + '] ' : ''}"${r.titulo}" (ID ${r.id.slice(0, 8)}, ${r.estado || '-'}${r.agente ? ', ' + r.agente : ''}${r.act ? ', ' + fecha(r.act) : ''}; ${r.motivos.join(', ')})${r.resumen ? ': ' + r.resumen : ''}${r.archivos?.length ? ' Archivos: ' + r.archivos.join(', ') : ''}`
      ).join('') +
      '\nSi alguno ya resolvió parte de lo que te piden, partí de ahí y no lo repitas.)'
    );
  } catch {
    return '';
  }
}
