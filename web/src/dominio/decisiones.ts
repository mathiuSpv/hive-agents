// Decisiones que la persona fijó en cada proyecto. Se les pasan a los agentes nuevos.
import { S } from './estado.ts';
import { tarea } from './tareas.ts';
import type { Escalacion } from './tipos.ts';

export const decis = (pid: string) => ((S.decisiones ||= {})[pid] ||= []);
export function anotarDecision(pid: string | undefined, texto: unknown) {
  const txt = String(texto || '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 500);
  if (!pid || !txt) return false;
  const L = decis(pid);
  if (L.some(d => d.txt === txt)) return false;
  L.push({ t: Date.now(), txt });
  if (L.length > 40) L.splice(0, L.length - 40);
  return true;
}
export function decisionDeEsc(x: Escalacion, texto: string) {
  const t = tarea(x.tareaId);
  if (t && x.tipo === 'consulta' && x.pregunta) anotarDecision(t.proyectoId, `${x.pregunta} → ${texto}`);
}
