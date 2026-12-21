// Cada acción del Orquestador, explicada para la persona.
import { sinManejar, type Recibida } from './acciones.ts';
import { lista } from '../base/texto.ts';
import { efimera, tituloEfi } from './efimeras.ts';
import { preguntaDe } from './escalaciones.ts';
import { leerLoop, ritmoTxt } from './loop.ts';
import { plantilla } from './plantillas.ts';
import { buscarProy, tarea } from './tareas.ts';

const HACER: Record<string, string> = {
  pausar: 'Pausar el loop de',
  reanudar: 'Reanudar el loop de',
  cortar: 'Cortar el loop de',
  ahora: 'Adelantar la próxima vuelta de',
  limites: 'Cambiar los límites del loop de'
};
const HACER_FLUJO: Record<string, string> = {
  pausar: 'Pausar el workflow',
  reanudar: 'Reanudar el workflow',
  cortar: 'Cortar el workflow',
  reintentar: 'Reintentar un paso de',
  desde: 'Rehacer desde un paso de'
};
const loopTxt = (v: unknown) => {
  const l = leerLoop(v);
  return typeof l === 'string' ? ' · loop' : ` · loop hasta que ${l.hasta}, ${ritmoTxt(l)}, máximo ${l.max}`;
};
export function describir(a: Recibida) {
  const t = tarea('tarea' in a ? a.tarea : undefined),
    x = t || !('tarea' in a) ? undefined : efimera(a.tarea),
    tt = t ? `“${t.titulo}”` : x ? `la Ephemeral task “${tituloEfi(x, 80)}”` : `la tarea ${'tarea' in a ? a.tarea : undefined}`;
  switch (a.tipo) {
    case 'crear_tarea':
      return `Crear en ${buscarProy(a.proyecto)?.nombre || a.proyecto}: “${a.titulo}” · ${a.nombre ? a.nombre + ' · ' : ''}${a.rol || 'general'}${a.ticket ? ' · ticket ' + a.ticket : ''}${a.modelo ? ' · ' + a.modelo : ''}${a.worktree ? ' · worktree' : ''}${a.loop ? loopTxt(a.loop) : a.iniciar ? ' · a la cola' : ''}`;
    case 'loop':
      return `${HACER[String(a.hacer)] || 'Cambiar'} ${tt}${a.hacer !== 'limites' ? '' : [a.max_vueltas != null && `${a.max_vueltas} vueltas`, a.cada_min != null && `cada ${a.cada_min} min`].filter(Boolean).map((x, i) => (i ? ', ' : ': ') + x).join('')}`;
    case 'crear_workflow':
      return `Crear el workflow en ${buscarProy(a.proyecto)?.nombre || a.proyecto}: “${a.titulo}”${Array.isArray(a.pasos) ? ` · ${a.pasos.length} ${a.pasos.length === 1 ? 'paso' : 'pasos'}` : ''}${a.ticket ? ' · ticket ' + a.ticket : ''}${a.worktree ? ' · worktree' : ''}`;
    case 'workflow':
      return `${HACER_FLUJO[String(a.hacer)] || 'Cambiar el workflow'} ${tt}${a.paso ? ': ' + a.paso : ''}`;
    case 'guardar_plantilla':
      return `Guardar ${tt} como plantilla “${a.nombre}”`;
    case 'usar_plantilla':
      return `Usar la plantilla “${plantilla(a.plantilla)?.nombre || a.plantilla}” en ${buscarProy(a.proyecto)?.nombre || a.proyecto}: “${a.titulo}”`;
    case 'borrar_plantilla':
      return `Borrar la plantilla “${plantilla(a.plantilla)?.nombre || a.plantilla}”`;
    case 'permiso':
      return `${a.aprobar ? 'Aprobar' : 'Rechazar'} el permiso`;
    case 'pedir_ok':
      return `Pedir tu OK para: ${a.que}`;
    case 'leer_externo':
      return `Leer con ${a.comando}`;
    case 'agregar_proyecto':
      return `Agregar el proyecto ${a.nombre || ''} (${a.carpeta}${a.entorno ? ', en ' + a.entorno : ''})`;
    case 'quitar_proyecto':
      return `Quitar el proyecto ${buscarProy(a.proyecto)?.nombre || a.proyecto}`;
    case 'iniciar':
      return `Iniciar ${tt}`;
    case 'detener':
      return `Detener ${tt}`;
    case 'hecha':
      return `Marcar hecha ${tt}`;
    case 'ephemeral':
      return `⚡ Ephemeral task${a.proyecto ? ' en ' + (buscarProy(a.proyecto)?.nombre || a.proyecto) : ''}: ${String(a.pedido || '').slice(0, 160)}`;
    case 'leer_ephemeral':
      return `Leer el resultado de ${tt}`;
    case 'finalizar_ephemeral':
      return `Finalizar y borrar ${tt}`;
    case 'abrir':
      return (
        'Abrirte ' +
        lista(a.rutas || a.ruta)
          .map(r => String(r).split(/[\\/]/).pop())
          .join(', ')
      );
    case 'leer_artifact':
      return `Leer el artifact ${a.link}${t ? ' para ' + (t.nombre || t.titulo) : ''}`;
    case 'abrir_login':
      return `Abrir el navegador para que inicies sesión${a.cuenta ? ' con ' + a.cuenta : ''}`;
    case 'login_listo':
      return 'Marcar el login como listo';
    case 'prioridad':
      return `Prioridad ${a.nivel} para ${tt}`;
    case 'decision':
      return `Guardar decisión en ${buscarProy(a.proyecto)?.nombre || a.proyecto}: ${a.texto}`;
    case 'olvidar_decision':
      return `Olvidar la decisión ${a.n} de ${buscarProy(a.proyecto)?.nombre || a.proyecto}`;
    case 'mensaje':
      return `Escribirle a ${tt}: ${a.texto}`;
    case 'a_la_persona':
      return a.tarea ? `Dejarte para revisar: ${tarea(a.tarea)?.titulo || a.tarea}` : `Pasarte la consulta “${preguntaDe(a.consulta) || a.consulta}”`;
    case 'responder':
      return `Responder “${preguntaDe(a.consulta) || a.consulta}”: ${a.texto}`;
    default:
      return `Acción desconocida: ${sinManejar(a)}`;
  }
}
