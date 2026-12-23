// Motor de los workflows: arranca cada paso cuando le toca, pasa los resultados, atiende las verificaciones y frena si algo falla. No abre
// sesiones propias. Lo que se le puede hacer a un workflow desde el chat o desde su tarjeta devuelve '' o por qué no se pudo.
import { emitir } from '../base/bus.ts';
import { uid } from '../base/texto.ts';
import { bloques, legible, sinBloques } from '../dominio/bloques.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { entDe } from '../dominio/entornos.ts';
import { cerrarEsc, escDe, esperaRespuesta } from '../dominio/escalaciones.ts';
import { procs, S } from '../dominio/estado.ts';
import { arrancables, flujoVivo, leerVeredicto, listos, MAX_RECHAZOS, nuevoFlujo, recortar, siguientes } from '../dominio/flujo.ts';
import { frenoUso, usaComite } from '../dominio/limites.ts';
import { pedidoPaso } from '../dominio/prompts.ts';
import { aPendiente, encolar, jefeDe, nombrar, pasoDe, proy, tarea } from '../dominio/tareas.ts';
import type { Flujo, PasoFlujo, PasoPlan, Prioridad, Tarea } from '../dominio/tipos.ts';
import { liberarSesion } from '../puente/claude.ts';
import { avisar } from './avisos.ts';
import { comite, revisarOChad } from './comite.ts';
import { guardar } from './guardado.ts';
import { cerrarEquipo } from './vueltas.ts';
import { crearWt } from './worktree.ts';

const NO_ES = 'Esa tarea no es un workflow en marcha.';
function listo() {
  guardar();
  emitir('todo');
  emitir('planificar');
  return '';
}
const tareasDe = (f: Flujo) => f.pasos.flatMap((p): [PasoFlujo, Tarea][] => {
  const h = tarea(p.tareaId);
  return h ? [[p, h]] : [];
});

/** La tarea contenedora. Sus pasos se crean recién cuando arrancan. */
export function crearFlujo(o: { titulo: string; objetivo: string; proyectoId: string; ticket: string; usarWt: boolean; prio: Prioridad; pasos: PasoPlan[] }) {
  const ahora = Date.now();
  const t: Tarea = {
    id: uid(),
    nombre: nombrar(),
    titulo: o.titulo,
    detalle: o.objetivo,
    proyectoId: o.proyectoId,
    rol: 'general',
    ticket: o.ticket,
    usarWt: o.usarWt,
    prio: o.prio,
    estado: 'esperando',
    creada: ahora,
    act: ahora,
    origen: 'orquestador',
    flujo: nuevoFlujo(o.pasos)
  };
  S.tareas.push(t);
  feed(t, 'on', `Workflow aprobado: ${o.pasos.length} pasos.`);
  return t;
}

const preparando = new Set<string>();
/** La carpeta es una para todos los pasos: se crea antes del primero. */
async function prepararWt(t: Tarea) {
  if (preparando.has(t.id)) return;
  preparando.add(t.id);
  t.entorno = entDe(t);
  try {
    await crearWt(t, proy(t.proyectoId));
  } catch (e) {
    const f = S.tareas.includes(t) && flujoVivo(t);
    if (f) frenar(t, f, 'No pude crear el worktree: ' + (e as Error).message);
  } finally {
    preparando.delete(t.id);
  }
  listo();
}
/** Arranca lo que se pueda. Lo llama el planificador cada vez que algo cambia: es el único que pone pasos en la cola. */
export function avanzar(t: Tarea) {
  const f = flujoVivo(t);
  if (f?.estado !== 'activo') return;
  delete t.frena;
  if (f.pasos.every(p => p.estado === 'listo')) return terminarFlujo(t, f);
  const L = arrancables(f);
  if (!L.length) {
    const mal = f.pasos.find(p => p.estado === 'fallo');
    if (!mal || f.pasos.some(p => p.estado === 'curso')) return;
    frenar(t, f, `Sigue sin resolverse "${mal.titulo}".`);
    guardar();
    emitir('todo');
    return;
  }
  // Como las vueltas de un loop: con el plan muy usado no empieza nada nuevo, tenga la prioridad que tenga.
  if (frenoUso()) {
    t.frena = 'uso';
    return;
  }
  if (t.usarWt && !t.worktree) {
    prepararWt(t);
    return;
  }
  for (const p of L) lanzar(t, f, p);
}
function lanzar(t: Tarea, f: Flujo, p: PasoFlujo) {
  let h = tarea(p.tareaId);
  if (!h) {
    const ahora = Date.now();
    h = {
      id: uid(),
      nombre: nombrar(),
      titulo: p.titulo,
      detalle: '',
      proyectoId: t.proyectoId,
      rol: p.rol,
      ticket: t.ticket || '',
      usarWt: false,
      modelo: p.modelo || '',
      estado: 'nueva',
      creada: ahora,
      act: ahora,
      origen: 'equipo',
      jefeId: t.id
    };
    S.tareas.push(h);
    p.tareaId = h.id;
  }
  Object.assign(h, { prio: t.prio || 'normal', worktree: t.worktree || null, rama: t.rama || null });
  if (!h.sesion) h.entorno = t.entorno;
  // Se arma recién ahora, con lo que informaron los anteriores.
  h.detalle ||= pedidoPaso(t, f, p);
  p.estado = 'curso';
  h._recien = true;
  t.act = Date.now();
  encolar(h);
}
/** No arranca nada más. Lo que ya estaba trabajando termina. */
function aquietar(f: Flujo, estado: 'pausado' | 'detenido', motivo: string) {
  f.estado = estado;
  f.motivo = motivo;
  for (const [p, h] of tareasDe(f)) if (p.estado === 'curso' && h.estado === 'encola' && h._recien) aPendiente(p, h);
}
function frenar(t: Tarea, f: Flujo, motivo: string) {
  aquietar(f, 'detenido', motivo);
  t.act = Date.now();
  feed(t, 'al', 'Workflow detenido. ' + motivo);
  avisar(`El workflow se detuvo: ${t.titulo}. ${motivo}`, t.id);
  const siguen = f.pasos.filter(p => p.estado === 'curso').length;
  chatSis(
    `🧩 El workflow **${t.titulo}** se detuvo con ${listos(f)} de ${f.pasos.length} pasos listos. ${motivo}${siguen ? `\n\n${siguen === 1 ? 'Termina el paso que estaba' : 'Terminan los pasos que estaban'} trabajando y no arranca ninguno nuevo.` : ''}\n\nDesde su tarjeta podés reintentar el paso o rehacer desde ahí, o pedímelo acá.`,
    { tareaId: t.id }
  );
}

/** Un paso no pudo terminar. mensaje: lo que tiene que saber si se lo reintenta. */
export function fallarPaso(h: Tarea, motivo: string, mensaje?: string) {
  const t = jefeDe(h),
    f = flujoVivo(t),
    p = pasoDe(h);
  h.estado = 'interrumpida';
  h.error = motivo;
  if (mensaje) h.mensaje = mensaje;
  if (!t || !f || !p) return;
  p.estado = 'fallo';
  frenar(t, f, `Falló "${p.titulo}": ${motivo}`);
}
/** Un paso cerró su turno sin nada pendiente. texto: lo último que dijo. */
export function terminarPaso(h: Tarea, texto: string) {
  const t = jefeDe(h),
    f = flujoVivo(t),
    p = pasoDe(h);
  h.sugerencia = null;
  h.error = null;
  if (!t || !f || !p) {
    h.estado = 'hecha';
    return;
  }
  t.act = Date.now();
  const v = p.verifica ? leerVeredicto(bloques(texto, 'veredicto')) : undefined;
  if (p.verifica && !v)
    return fallarPaso(h, 'Terminó sin decir si aprueba o no.', 'Cerraste sin un bloque veredicto que se entienda. Si ya verificaste todo, repetí tu conclusión y agregalo al final, como dice abajo; si no, seguí verificando.');
  p.resultado = recortar(p.verifica ? legible(texto).trim() : sinBloques(texto));
  h.final = p.resultado.slice(0, 3000);
  h.estado = 'hecha';
  p.estado = 'listo';
  feed(h, v && !v.aprueba ? 'al' : 'ok', sinBloques(texto) || 'Terminó su paso.');
  if (!v) {
    // Si había corregido, quien lo verifica mira de nuevo, en su misma sesión.
    for (const [q, hq] of tareasDe(f))
      if (q.verifica === p.id && q.estado === 'pendiente' && hq.sesion)
        hq.mensaje = `"${p.titulo}" volvió a trabajar después de tu verificación. Esto informó:\n${p.resultado}\n\nVerificá de nuevo todo el paso, no solo lo que habías marcado.`;
    feed(t, 'ok', `🧩 Paso ${listos(f)} de ${f.pasos.length}: terminó "${p.titulo}".`);
    return;
  }
  const x = f.pasos.find(q => q.id === p.verifica)!;
  if (v.aprueba) {
    // Otra verificación lo mandó a corregir mientras esta trabajaba: lo que aprobó ya no es lo que va a quedar.
    if (x.estado !== 'listo') volverAVerificar(p, h);
    feed(t, 'ok', `🧩 "${p.titulo}" aprobó "${x.titulo}".`);
    return;
  }
  x.rechazos++;
  corregir(t, f, x, p, v.hallazgos.length ? v.hallazgos.map(s => '- ' + s).join('\n') : recortar(sinBloques(texto), 2000) || '(no dijo por qué)');
}
function volverAVerificar(p: PasoFlujo, h: Tarea) {
  p.estado = 'pendiente';
  h.estado = 'interrumpida';
}
/** p rechazó a x: x corrige en su misma sesión y después lo vuelven a mirar todos los que lo verifican. */
function corregir(t: Tarea, f: Flujo, x: PasoFlujo, p: PasoFlujo, hallazgos: string) {
  const h = tarea(x.tareaId)!;
  for (const [q, hq] of tareasDe(f)) if (q.verifica === x.id && q.estado === 'listo') volverAVerificar(q, hq);
  h.mensaje = [h.mensaje, `La verificación "${p.titulo}" rechazó tu paso. Corregí esto y, al terminar, informá de nuevo cómo quedó todo tu paso:\n${hallazgos}`].filter(Boolean).join('\n\n');
  h.estado = 'interrumpida';
  feed(t, 'al', `🧩 "${p.titulo}" rechazó "${x.titulo}" (${x.rechazos <= MAX_RECHAZOS ? `${x.rechazos} de ${MAX_RECHAZOS}` : 'ya estaba detenido'}): ${hallazgos}`);
  if (x.rechazos < MAX_RECHAZOS) {
    // Si ya había fallado por otra verificación, sigue así.
    if (x.estado === 'listo') x.estado = 'pendiente';
    return;
  }
  // Con varias verificaciones a la vez puede llegar otro rechazo cuando ya se había detenido: se suma a lo que va a corregir, sin otro aviso.
  const ya = x.estado === 'fallo';
  x.estado = 'fallo';
  h.error = `Lo rechazaron ${x.rechazos} veces. Lo último, de "${p.titulo}":\n${hallazgos}`;
  if (!ya) frenar(t, f, `Rechazaron ${x.rechazos} veces "${x.titulo}". Lo último, de "${p.titulo}":\n${hallazgos}`);
}
/** La persona detuvo el turno de un paso: no sigue nada hasta que lo reanude. */
export function detuvoPaso(h: Tarea) {
  const f = flujoVivo(jefeDe(h)),
    p = pasoDe(h);
  if (f?.estado === 'activo' && p) aquietar(f, 'pausado', `Detuviste "${p.titulo}".`);
}
/** Lo que informaron los pasos, repartido para que entre lo de todos. */
function resumen(f: Flujo) {
  const n = Math.floor(2700 / f.pasos.length);
  return [`Workflow de ${f.pasos.length} pasos, ${listos(f)} listos. ${f.motivo || ''}`.trim(), ...f.pasos.map(p => `- ${p.titulo}${p.estado === 'listo' ? '' : ' (no terminó)'}: ${(p.resultado || '-').replace(/\s+/g, ' ').slice(0, n)}`)].join('\n').slice(0, 3000);
}
/** Terminaron todos los pasos: de acá en adelante sigue como cualquier tarea. */
function terminarFlujo(t: Tarea, f: Flujo) {
  f.estado = 'terminado';
  delete f.motivo;
  t.final = resumen(f);
  t.act = Date.now();
  feed(t, 'ok', 'Terminaron todos los pasos del workflow.');
  if (usaComite(t)) comite(t);
  else {
    t.estado = 'revisar';
    revisarOChad(t);
  }
  guardar();
  emitir('todo');
}
/** Corta lo que esté trabajando y da el workflow por terminado. */
export function cerrarFlujo(t: Tarea, motivo: string) {
  const f = flujoVivo(t);
  if (!f) return false;
  f.estado = 'terminado';
  f.motivo = motivo;
  delete t.frena;
  for (const [p, h] of tareasDe(f))
    if (p.estado === 'curso') {
      p.estado = 'fallo';
      h.error = 'Se cortó junto con el workflow.';
    }
  cerrarEquipo(t, '(workflow terminado)');
  t.final = resumen(f);
  return true;
}

export function pausarFlujo(t?: Tarea | null) {
  const f = flujoVivo(t);
  if (!t || !f) return NO_ES;
  if (f.estado !== 'activo') return f.estado === 'pausado' ? 'Ya está en pausa.' : 'Ya está detenido.';
  aquietar(f, 'pausado', 'Lo pausaste.');
  delete t.frena;
  feed(t, 'wt', f.pasos.some(p => p.estado === 'curso') ? 'Workflow en pausa: termina lo que está trabajando y no arranca nada más.' : 'Workflow en pausa.');
  return listo();
}
/** Vuelve a andar, y con él los pasos que habían quedado a medias. */
function activar(t: Tarea, f: Flujo, que: string) {
  f.estado = 'activo';
  delete f.motivo;
  for (const [p, h] of tareasDe(f)) {
    if (p.estado !== 'curso' || h.estado !== 'interrumpida') continue;
    // Si esperaba una respuesta, la sigue esperando.
    if (esperaRespuesta(h.id) && !h.mensaje) {
      h.estado = 'esperando';
      h.error = null;
    } else encolar(h);
  }
  feed(t, 'on', que);
  return listo();
}
export function reanudarFlujo(t?: Tarea | null) {
  const f = flujoVivo(t);
  if (!t || !f) return NO_ES;
  if (f.estado === 'activo') return 'No está en pausa.';
  const mal = f.pasos.find(p => p.estado === 'fallo');
  if (mal) return `"${mal.titulo}" no terminó bien: reintentalo o rehacelo desde ahí.`;
  return activar(t, f, 'Workflow reanudado.');
}
/** Detiene lo que esté trabajando. La tarea queda para revisar, con lo que se haya hecho. */
export function cortarFlujo(t?: Tarea | null) {
  if (!t || !cerrarFlujo(t, 'Lo cortaste.')) return NO_ES;
  t.estado = 'revisar';
  t.act = Date.now();
  feed(t, 'wt', 'Workflow cortado.');
  return listo();
}
const pasoPorId = (f: Flujo, v: unknown) => f.pasos.find(p => p.id === String(v ?? '').trim());
const NO_PASO = (f: Flujo) => `No existe ese paso. Hay: ${f.pasos.map(p => p.id).join(', ')}.`;
/** Ese paso sigue en su misma sesión. Los que ya terminaron no se tocan. */
export function reintentarPaso(t: Tarea | null | undefined, id: unknown) {
  const f = flujoVivo(t);
  if (!t || !f) return NO_ES;
  const p = pasoPorId(f, id),
    h = tarea(p?.tareaId);
  if (!p) return NO_PASO(f);
  const aMedias = p.estado === 'curso' && h?.estado === 'interrumpida';
  if (!h || (p.estado !== 'fallo' && !aMedias)) return p.estado === 'listo' ? 'Ese paso terminó bien: para repetirlo, rehacelo desde ahí.' : p.estado === 'curso' ? 'Ese paso ya está en marcha.' : 'A ese paso todavía no le toca.';
  if (!aMedias) p.estado = 'pendiente';
  // Con la decisión de la persona, vuelve a tener sus rondas de verificación.
  p.rechazos = 0;
  return activar(t, f, `Reintenta "${p.titulo}".`);
}
/** Ese paso y los que dependen de él empiezan de cero, en sesiones nuevas. */
export function rehacerDesde(t: Tarea | null | undefined, id: unknown) {
  const f = flujoVivo(t);
  if (!t || !f) return NO_ES;
  const p = pasoPorId(f, id);
  if (!p) return NO_PASO(f);
  if (!p.tareaId) return 'Ese paso todavía no arrancó.';
  const L = [p, ...siguientes(f.pasos, p.id)],
    ocupado = L.find(q => q.tareaId && (procs.has(q.tareaId) || ['encola', 'curso'].includes(tarea(q.tareaId)?.estado || '')));
  if (ocupado) return `"${ocupado.titulo}" está trabajando: esperá a que termine o detenelo primero.`;
  for (const q of L) {
    q.estado = 'pendiente';
    q.rechazos = 0;
    delete q.resultado;
    const h = tarea(q.tareaId);
    if (!h) continue;
    const x = escDe(h.id);
    if (x) cerrarEsc(x, '(el paso se rehace)', 'sistema');
    for (const l of S.logins || []) l.tareas = l.tareas.filter(i => i !== h.id);
    liberarSesion(h.sesion);
    for (const k of ['sinLeer', 'dudoso', 'novedades', 'final', 'frena'] as const) delete h[k];
    Object.assign(h, { estado: 'nueva', sesion: null, detalle: '', mensaje: null, error: null, permisosTurno: [], bandeja: [] });
  }
  return activar(t, f, `Rehace desde "${p.titulo}"${L.length > 1 ? `, con ${L.length - 1} que ${L.length === 2 ? 'depende' : 'dependen'} de él` : ''}.`);
}
