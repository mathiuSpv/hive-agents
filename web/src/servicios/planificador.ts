// Reparte las novedades a los responsables y arranca lo que está en cola según prioridad, uso del plan y máximo en paralelo.
import { PRIO } from '../dominio/constantes.ts';
import { S, procs } from '../dominio/estado.ts';
import { frenoUso, topePrio } from '../dominio/limites.ts';
import { enEspera, frenoLoop } from '../dominio/loop.ts';
import { congelada, descendientes, encolar, hijos, pasoDe, sumarAprobados } from '../dominio/tareas.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { iniciar } from './agentes.ts';
import { tray } from './bandeja.ts';
import { avanzar } from './flujos.ts';

const orden = (t: Tarea) => PRIO[t.prio || 'normal'] ?? 1;

export function planificar() {
  for (const t of S.tareas.filter(t => t.flujo)) avanzar(t);
  for (const j of S.tareas) {
    if (congelada(j)) continue;
    if (!j.bandeja?.length || procs.has(j.id) || ['curso', 'encola', 'hecha', 'interrumpida', 'nueva'].includes(j.estado)) continue;
    if (hijos(j).some(h => ['curso', 'encola'].includes(h.estado)) && !j.bandeja.some(b => b.k !== 'fin')) continue;
    const B = j.bandeja;
    j.bandeja = [];
    j.novedades = B;
    const permisos = B.flatMap(b => b.permisos || []);
    encolar(
      j,
      'Novedades:\n\n' +
        B.map(b => b.s).join('\n\n---\n\n') +
        (hijos(j).length
          ? '\n\nSeguí: respondé las consultas, integrá lo que terminó y sumá o cerrá gente si hace falta.'
          : '\n\nSeguí con tu parte.'),
      permisos.length ? permisos : undefined,
      // En un loop, si la vuelta falla, esto se guarda para la que sigue. Lo demás ya no sirve.
      B.flatMap(b => (b.k === 'msg' && !b.permisos ? b.s : [])).join('\n\n')
    );
  }
  const tope = topePrio(),
    max = +(S.config.maxPar || 0),
    ahora = Date.now(),
    usoAlto = frenoUso();
  let libres = max ? max - procs.size : Infinity;
  for (const t of S.tareas
    .filter(t => t.estado === 'encola' && !procs.has(t.id) && !congelada(t))
    .sort((a, b) => orden(a) - orden(b) || (a.colaT || 0) - (b.colaT || 0))) {
    const freno = frenoLoop(t, ahora, usoAlto);
    if (freno) {
      t.frena = freno;
      continue;
    }
    // A quien trabajaba en la vuelta anterior, o en un paso del workflow, lo están cortando: hasta que cierre puede tocar los mismos archivos.
    // Su equipo de después, en cambio, trabaja a la par como el de cualquier tarea.
    if (descendientes(t).some(h => procs.has(h.id) && (enEspera(t) || !!pasoDe(h)))) {
      delete t.frena;
      continue;
    }
    if (orden(t) > tope) {
      t.frena = 'uso';
      continue;
    }
    if (libres <= 0) {
      t.frena = 'max';
      continue;
    }
    delete t.frena;
    libres--;
    sumarAprobados(t);
    iniciar(t);
  }
  tray();
}
