// Ejecuta las acciones que propone el Orquestador.
import { emitir } from '../base/bus.ts';
import { claveCarpeta, nombreDe, rutaLocal } from '../base/rutas.ts';
import { nomSistema } from '../base/sistema.ts';
import { uid, lista } from '../base/texto.ts';
import { MOD, esPrio } from '../dominio/constantes.ts';
import { chatSis } from '../dominio/chat.ts';
import { anotarDecision, decis } from '../dominio/decisiones.ts';
import { efimera } from '../dominio/efimeras.ts';
import { cerrarEsc, escDe, escId } from '../dominio/escalaciones.ts';
import { distroEn, distros, entGeneral, entProy, leerEnt, nomEnt, sirve } from '../dominio/entornos.ts';
import { S, rolesDe } from '../dominio/estado.ts';
import { lecturaExterna } from '../dominio/externas.ts';
import { permLocal } from '../dominio/eventos.ts';
import { conBarra, flujoVivo, leerPasos, MAX_PARALELO, planTxt } from '../dominio/flujo.ts';
import { leerLoop, loopVivo, ritmoTxt } from '../dominio/loop.ts';
import { borrarPlantilla, guardarPlantilla, plantilla } from '../dominio/plantillas.ts';
import { buscarProy, encolar, escribirle, hijos, nombrar, pasoDe, pasoQuieto, sinMensajes, sumarMensaje, tarea } from '../dominio/tareas.ts';
import { D } from '../puente/escritorio.ts';
import { detener } from './agentes.ts';
import type { AccionGuardada, Escalacion, Mensaje, Modelo, Proyecto, Tarea } from '../dominio/tipos.ts';
import { sinManejar, type De, type Recibida } from '../dominio/acciones.ts';
import { abrirArchivos } from './archivos.ts';
import { artifactParaChad, leerArtifacts } from './artifacts.ts';
import { avisar } from './avisos.ts';
import { cerrar, marcarHecha } from './cierre.ts';
import { aPersona, permiso, responderEsc } from './consultas.ts';
import { crearEfimera, detenerEfimera, finalizarEfimera, reintentarEfimera } from './efimeras.ts';
import { avisarFaltantes, cargarRoles, cargarRolesDe, entornoPara } from './entornos.ts';
import { entregarLecturas, leerExterna } from './externas.ts';
import { cortarFlujo, crearFlujo, pausarFlujo, reanudarFlujo, rehacerDesde, reintentarPaso } from './flujos.ts';
import { guardar } from './guardado.ts';
import { ahoraLoop, cortarLoop, limitesDe, pausarLoop, ponerLimites, reanudarLoop, subeLimites } from './loops.ts';
import { loginListo, pedirLogin } from './sesiones.ts';

const ES_SUYA = 'Eso lo contesta la persona: en un turno automático no se responde por ella.';
const SOLO_PERSONA = 'Un loop solo se crea o se maneja a pedido de la persona, no en un turno automático.';
const FLUJO_PERSONA = 'Un workflow solo se crea o se maneja a pedido de la persona, no en un turno automático.';
/**
 * Deja un pedido esperando el OK de la persona, en el mensaje m. Con acciones, aprobarlo ejecuta justo esas; si no, abre un turno del
 * Orquestador con lo que dice como.
 */
function pedirOk(m: Mensaje, que: string, como: string, acciones?: AccionGuardada[]) {
  const nq = (v: unknown) =>
      String(v || '')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim(),
    ya = (S.okOrq || []).find(o => o.estado === 'abierta' && !o.acciones === !acciones && nq(o.que) === nq(que));
  if (ya) {
    ya.como = como || ya.como || '';
    if (acciones) ya.acciones = acciones;
    ya.t = Date.now();
    (m.oks ||= []).push(ya.id);
    return false;
  }
  const o = { id: uid(), que, como, ...(acciones && { acciones }), estado: 'abierta' as const, t: Date.now() };
  (S.okOrq ||= []).push(o);
  (m.oks ||= []).push(o.id);
  avisar('El Orquestador pide tu OK: ' + que);
  return true;
}
/** Esa acción no hace nada todavía: solo pregunta. */
export const soloPideOk = (a: AccionGuardada & { loop?: unknown }) => (a.tipo === 'crear_tarea' && !!a.loop) || a.tipo === 'crear_workflow' || a.tipo === 'usar_plantilla';
/** Lo que se le puede hacer a un workflow. */
const HACER_FLUJO: Record<string, (t: Tarea | null | undefined, paso: unknown) => string> = { pausar: pausarFlujo, reanudar: reanudarFlujo, cortar: cortarFlujo, reintentar: reintentarPaso, desde: rehacerDesde };
/** Si piden un rol que no está en la lista: pudieron sumar el agente desde que arrancó la app, y hay que volver a leerla. */
const faltaRol = (p: Proyecto | null | undefined, pedidos: unknown[]): p is Proyecto =>
  !!p && pedidos.some(r => typeof r === 'string' && r && r !== 'general' && !rolesDe(entProy(p), p.id).some(x => x.n === r));
/** Con el plan ya aprobado lo crea; si no, se lo muestra entero a la persona. */
function pedirFlujo(a: De<'crear_workflow'>, m: Mensaje, aprobado: boolean) {
  const p = buscarProy(a.proyecto);
  if (!p) return 'No existe ese proyecto.';
  const titulo = String(a.titulo || '').replace(/\s+/g, ' ').trim().slice(0, 140),
    objetivo = String(a.objetivo || '').trim();
  if (!titulo) return 'Falta el título.';
  if (!objetivo) return 'No creé el workflow. Falta el objetivo.';
  const leidos = leerPasos(a.pasos);
  if (typeof leidos === 'string') return 'No creé el workflow. ' + leidos;
  // Lo que se muestra es lo que va a correr, aunque después cambie el modelo por defecto o venga de otro proyecto. Un agente que no está
  // instalado ahí corre como general, igual que en una tarea.
  const pasos = leidos.map(x => ({ ...x, rol: rolesDe(entProy(p), p.id).some(r => r.n === x.rol) ? x.rol : 'general', modelo: x.modelo || S.config.mEmp })),
    ticket = String(a.ticket || '').replace(/\D/g, ''),
    worktree = !!a.worktree && !!ticket,
    prioridad = esPrio(a.prioridad) ? a.prioridad : 'normal';
  if (aprobado) {
    crearFlujo({ titulo, objetivo, proyectoId: p.id, ticket, usarWt: worktree, prio: prioridad, pasos });
    return 'ok';
  }
  const como = [
    'Objetivo:',
    conBarra(objetivo),
    `Pasos: ${pasos.length}. Los que solo leen van hasta de a ${MAX_PARALELO}; los que editan, de a uno.`,
    `Carpeta: ${worktree ? 'un worktree nuevo para el ticket ' + ticket : 'la del proyecto' + (a.worktree ? ' (sin worktree: falta el ticket)' : '')}`,
    'Push, PR, merge, publicar y deploy quedan bloqueados en los pasos.',
    '',
    planTxt(pasos)
  ].join('\n');
  pedirOk(m, `Crear el workflow “${titulo}” en ${p.nombre}`, como, [{ tipo: 'crear_workflow', proyecto: p.id, titulo, objetivo, ticket, worktree, prioridad, pasos } as AccionGuardada]);
  return 'ok';
}
/** Devuelve 'ok' o el motivo por el que no se pudo, para mostrarlo en el chat. */
async function ejecutar(a: Recibida, m: Mensaje, lecturas: Promise<string>[], persona: boolean, aprobado: boolean): Promise<string> {
  const t = 'tarea' in a && a.tarea ? tarea(a.tarea) : null,
    e = 'tarea' in a && !t ? efimera(a.tarea) : undefined,
    ajena = (x: Escalacion) => !persona && x.nivel !== 'chad';
  switch (a.tipo) {
    case 'permiso': {
      const x = escId(a.consulta);
      if (!x || x.estado !== 'abierta' || x.tipo !== 'permiso') return 'Ese permiso ya no está pendiente.';
      if (ajena(x)) return ES_SUYA;
      if (x.nivel === 'chad') {
        if (a.aprobar && !x.items.every(permLocal)) {
          aPersona(x);
          return 'Eso no es local: se lo pasé a la persona.';
        }
        permiso(x, !!a.aprobar, String(a.motivo || ''), 'el Orquestador');
        return 'ok';
      }
      permiso(x, !!a.aprobar, String(a.motivo || ''));
      return 'ok';
    }
    case 'pedir_ok': {
      const que = String(a.que || '').trim();
      if (!que) return 'Falta qué hacer.';
      return pedirOk(m, que, String(a.como || '')) ? 'ok' : 'ok (ya estaba pedido; sigue esperando el OK de la persona)';
    }
    case 'leer_externo': {
      const p = a.proyecto ? buscarProy(a.proyecto) : undefined;
      const l = a.proyecto && !p ? 'No existe ese proyecto.' : lecturaExterna(a.comando);
      if (typeof l !== 'string') {
        lecturas.push(leerExterna(l, p));
        return 'ok';
      }
      // También al Orquestador: si no, no se entera y cuenta otra causa.
      lecturas.push(Promise.resolve(`$ ${a.comando}\nHiveAgents no lo corrió: ${l}`));
      return l;
    }
    case 'agregar_proyecto': {
      const carpeta = String(a.carpeta || '').trim();
      if (!carpeta) return 'Falta la carpeta.';
      const pedido = a.entorno ? leerEnt(a.entorno) : undefined;
      if (a.entorno && !pedido) return `No existe ese entorno. Hay: ${[nomSistema().toLowerCase(), ...distros.map(d => 'wsl:' + d)].join(', ')}.`;
      const path = rutaLocal(carpeta, distroEn(pedido || entGeneral()) || distros[0]);
      if (!path) return 'La carpeta tiene que ser una ruta absoluta.';
      if (!(await D.fs.exists(path))) return 'No existe esa carpeta.';
      if (S.proyectos.some(p => claveCarpeta(p.path) === claveCarpeta(path))) return 'Ese proyecto ya está.';
      if (pedido && !sirve(pedido, path)) return `Desde ${nomEnt(pedido)} no se ve esa carpeta.`;
      const entorno = pedido || (await entornoPara(path)),
        nombre = String(a.nombre || '').trim() || nombreDe(path);
      S.proyectos.push({ id: uid(), nombre, path, entorno });
      if (entorno !== 'windows') {
        chatSis(`**${nombre}** usa el Claude Code y el git de **${nomEnt(entorno)}**. Lo podés cambiar en Ajustes → Avanzado.`);
        await cargarRoles(entorno);
      } else await cargarRolesDe(S.proyectos.at(-1)!);
      await avisarFaltantes(entorno);
      return 'ok';
    }
    case 'quitar_proyecto': {
      const p = buscarProy(a.proyecto);
      if (!p) return 'No existe ese proyecto.';
      if (S.tareas.some(x => x.proyectoId === p.id && x.estado !== 'hecha')) return 'Tiene tareas abiertas.';
      S.proyectos = S.proyectos.filter(x => x.id !== p.id);
      return 'ok';
    }
    case 'crear_tarea': {
      const p = buscarProy(a.proyecto);
      if (!p) return 'No existe ese proyecto.';
      const titulo = String(a.titulo || '').replace(/\s+/g, ' ').trim();
      if (!titulo) return 'Falta el título.';
      const ticket = String(a.ticket || '').replace(/\D/g, '');
      const now = Date.now();
      if (faltaRol(p, [a.rol])) await cargarRolesDe(p);
      const rol = rolesDe(entProy(p), p.id).some(r => r.n === a.rol) ? (a.rol as string) : 'general',
        modelo = MOD.includes(a.modelo as Modelo) ? (a.modelo as Modelo) : '';
      const loop = a.loop ? leerLoop(a.loop) : undefined;
      if (typeof loop === 'string') return 'No creé el loop. ' + loop;
      if (loop && !persona) return SOLO_PERSONA;
      if (loop && !aprobado) {
        const como = [
          ['Condición', loop.hasta],
          ['Ritmo', ritmoTxt(loop)],
          ['Máximo', loop.max === 1 ? '1 vuelta' : loop.max + ' vueltas'],
          ['Modelo', modelo || S.config.mEmp],
          ['Agente', rol + (a.worktree && ticket ? ', en su propio worktree' : '')],
          ['Pedido', String(a.detalle || '-')]
        ];
        pedirOk(m, `Crear el loop “${titulo}” en ${p.nombre}`, como.map(([k, v]) => `${k}: ${v}`).join('\n'), [{ ...a, proyecto: p.id, titulo, rol, modelo: modelo || S.config.mEmp } as AccionGuardada]);
        return 'ok';
      }
      S.tareas.push({
        id: uid(),
        nombre: nombrar(),
        ...(a.nombre ? { alias: String(a.nombre).trim().slice(0, 40) } : {}),
        titulo,
        detalle: String(a.detalle || ''),
        proyectoId: p.id,
        rol,
        ticket,
        usarWt: !!a.worktree && !!ticket,
        modelo,
        prio: esPrio(a.prioridad) ? a.prioridad : 'normal',
        estado: a.iniciar || loop ? 'encola' : 'nueva',
        creada: now,
        act: now,
        colaT: now,
        origen: 'orquestador',
        ...(loop && { loop })
      });
      return a.worktree && !ticket ? 'Creada sin worktree: falta el ticket.' : 'ok';
    }
    case 'loop': {
      if (!t) return 'No existe la tarea.';
      if (!persona) return SOLO_PERSONA;
      const hacer = { pausar: pausarLoop, reanudar: reanudarLoop, cortar: cortarLoop, ahora: ahoraLoop }[String(a.hacer)];
      if (hacer) return hacer(t) || 'ok';
      if (a.hacer !== 'limites') return 'No sé qué hacer con el loop: pausar, reanudar, cortar, ahora o limites.';
      const x = limitesDe(t, a);
      if (typeof x === 'string') return x;
      const l = loopVivo(t)!;
      if (aprobado || !subeLimites(l, x)) return ponerLimites(t, x) || 'ok';
      const de = (o: typeof x) => [o.max && `${o.max} vueltas como máximo`, o.cadaMin && `una cada ${o.cadaMin} min`].filter(Boolean).join(', ');
      pedirOk(m, `Subir los límites del loop “${t.titulo}”`, `Ahora: ${de(l)}\nQueda: ${de({ ...l, ...x })}\nVa por la vuelta ${l.vuelta}. Condición: ${l.hasta}`, [a]);
      return 'ok';
    }
    case 'crear_workflow':
      if (!persona) return FLUJO_PERSONA;
      const pf = buscarProy(a.proyecto);
      if (faltaRol(pf, Array.isArray(a.pasos) ? a.pasos.map(x => (x as { rol?: unknown } | null)?.rol) : [])) await cargarRolesDe(pf);
      return pedirFlujo(a, m, aprobado);
    case 'workflow': {
      if (!t) return 'No existe la tarea.';
      if (!persona) return FLUJO_PERSONA;
      const hacer = Object.hasOwn(HACER_FLUJO, String(a.hacer)) && HACER_FLUJO[String(a.hacer)];
      return hacer ? hacer(t, a.paso) || 'ok' : `No sé qué hacer con el workflow: ${Object.keys(HACER_FLUJO).join(', ')}.`;
    }
    case 'guardar_plantilla':
      if (!t) return 'No existe la tarea.';
      return persona ? guardarPlantilla(t, a.nombre) || 'ok' : FLUJO_PERSONA;
    case 'usar_plantilla': {
      if (!persona) return FLUJO_PERSONA;
      const pl = plantilla(a.plantilla);
      if (!pl) return 'No existe esa plantilla.';
      const pp = buscarProy(a.proyecto);
      if (faltaRol(pp, pl.pasos.map(x => x.rol))) await cargarRolesDe(pp);
      return pedirFlujo({ ...a, tipo: 'crear_workflow', titulo: a.titulo || pl.nombre, objetivo: String(a.pedido || '').trim() || pl.objetivo, pasos: pl.pasos }, m, aprobado);
    }
    case 'borrar_plantilla':
      return persona ? borrarPlantilla(a.plantilla) || 'ok' : FLUJO_PERSONA;
    case 'iniciar':
      if (e) return reintentarEfimera(e) ? 'ok' : 'Esa Ephemeral task no está para reintentar.';
      if (!t) return 'No existe la tarea.';
      if (loopVivo(t)) return 'Es un loop: usá la acción loop con reanudar o ahora.';
      if (flujoVivo(t)) return 'Es un workflow: usá la acción workflow con reanudar, reintentar o desde.';
      if (pasoDe(t)) return 'Es un paso de un workflow: usá la acción workflow con reintentar o desde.';
      // Un mensaje del mismo plan pudo ponerla en la cola antes.
      if (t.estado === 'encola') return 'ok';
      // Sin sesión y esperando: se cerró la app mientras leía un artifact.
      if (!['nueva', 'interrumpida'].includes(t.estado) && (t.sesion || t.estado !== 'esperando')) return 'No está para iniciar.';
      encolar(t);
      return 'ok';
    case 'detener':
      if (flujoVivo(t)) return 'Es un workflow: usá la acción workflow con pausar o cortar.';
      return (e ? detenerEfimera(e) : detener(t)) ? 'ok' : 'No está trabajando.';
    case 'mensaje': {
      if (e) return 'Es una Ephemeral task: no recibe mensajes.';
      if (!t) return 'No existe la tarea.';
      const texto = String(a.texto || '').trim();
      if (!texto) return 'Falta el texto.';
      const no = sinMensajes(t);
      if (no) return no;
      if (t.estado === 'curso') return 'Está trabajando: probá cuando termine el turno.';
      // Un loop que se cortó antes de que su primera vuelta empezara arranca con esto, como tarea común.
      if (!t.sesion && (t.estado === 'hecha' || (t.estado === 'revisar' && !t.loop && !t.flujo))) return 'La tarea nunca arrancó y ya no está para iniciar.';
      const x = escDe(t.id);
      if (x && ajena(x)) return ES_SUYA;
      if (x) cerrarEsc(x, texto, 'vos');
      if ((t.sesion || t.loop || t.flujo) && t.estado !== 'encola') escribirle(t, texto);
      else sumarMensaje(t, texto);
      return 'ok';
    }
    case 'hecha': {
      if (e) return 'Es una Ephemeral task: se cierra con finalizar_ephemeral.';
      if (!t) return 'No existe la tarea.';
      // Lo que falta en git no se puede hacer adentro: push y PR están bloqueados.
      if (loopVivo(t)) return 'Es un loop en marcha: cortalo primero.';
      if (flujoVivo(t)) return 'Es un workflow en marcha: cortalo primero.';
      if (pasoDe(t)) return 'Es un paso de un workflow: se cierra solo.';
      if (!a.forzar) {
        const f = await cerrar(t);
        if (!f) return 'ok';
        return f.falla
          ? `No la marqué: no pude revisar git (${f.falla}). Le pregunté a la persona si la marca hecha igual.`
          : `No la marqué: le falta ${f.items.join(', ')}. Le pregunté a la persona si lo cierro (commit, push y PR) o la marco hecha igual.`;
      }
      marcarHecha(t);
      return 'ok';
    }
    case 'ephemeral':
      return crearEfimera(a);
    case 'leer_ephemeral':
      if (!e) return 'No existe esa Ephemeral task.';
      if (!e.resultado) return 'Todavía no tiene resultado.';
      lecturas.push(Promise.resolve(`Ephemeral task ${e.id}, resultado completo:\n${e.resultado}`));
      return 'ok';
    case 'finalizar_ephemeral':
      if (!e) return 'No existe esa Ephemeral task.';
      finalizarEfimera(e);
      return 'ok';
    case 'abrir': {
      const R = lista(a.rutas || a.ruta);
      if (!R.length) return 'Faltan las rutas.';
      return await abrirArchivos(R, null);
    }
    case 'leer_artifact': {
      if (!a.link) return 'Falta el link.';
      if (t) {
        const no = sinMensajes(t);
        if (no) return no;
        if (!pasoQuieto(t)) t.estado = 'esperando';
        leerArtifacts(t, [a.link]);
      } else artifactParaChad(a.link);
      return 'ok';
    }
    case 'abrir_login': {
      const ts = (Array.isArray(a.tareas) ? a.tareas : []).map(tarea).filter((x): x is Tarea => !!x);
      const L = pedirLogin(a, ts[0] || null);
      if (!L) return 'Falta la cuenta o el perfil.';
      for (const x of ts.slice(1)) if (!L.tareas.includes(x.id)) L.tareas.push(x.id);
      return 'ok';
    }
    case 'login_listo': {
      const L = (S.logins || []).find(l => l.id === a.login && l.estado === 'abierta');
      if (!L) return 'No hay ese login abierto.';
      loginListo(L, 'me avisaste');
      return 'ok';
    }
    case 'prioridad':
      if (!t) return 'No existe la tarea.';
      if (!esPrio(a.nivel)) return 'Nivel inválido.';
      t.prio = a.nivel;
      for (const h of hijos(t)) h.prio = a.nivel;
      return 'ok';
    case 'decision': {
      const p = buscarProy(a.proyecto);
      if (!p) return 'No existe ese proyecto.';
      return anotarDecision(p.id, a.texto) ? 'ok' : 'Ya estaba o vino vacía.';
    }
    case 'olvidar_decision': {
      const p = buscarProy(a.proyecto);
      if (!p) return 'No existe ese proyecto.';
      const L = decis(p.id),
        i = (Number(a.n) || 0) - 1;
      if (!L[i]) return 'No existe esa decisión.';
      L.splice(i, 1);
      return 'ok';
    }
    case 'a_la_persona': {
      if (a.tarea) {
        const tt = tarea(a.tarea);
        if (tt?.porChad) {
          delete tt.porChad;
          avisar(`Para revisar: ${tt.titulo}`);
        }
        return 'ok';
      }
      const x = escId(a.consulta);
      if (!x || x.estado !== 'abierta') return 'Esa consulta ya no está abierta.';
      if (x.nivel === 'chad') aPersona(x);
      return 'ok';
    }
    case 'responder': {
      const x = escId(a.consulta);
      if (!x || x.estado !== 'abierta') return 'Esa consulta ya no está abierta.';
      if (x.tipo === 'permiso') return 'Para un permiso usá la acción permiso.';
      if (ajena(x)) return ES_SUYA;
      responderEsc(x, String(a.texto || ''), x.nivel === 'chad' ? 'el Orquestador' : 'la persona');
      return 'ok';
    }
    default:
      sinManejar(a);
      return 'Acción desconocida.';
  }
}
/**
 * persona: el plan sale de un mensaje de la persona o ella lo confirmó. Si no, pudo influirlo algo leído de afuera o de un agente.
 * aprobado: son las acciones guardadas en un pedido de OK, que ya aprobó.
 */
export async function ejecutarPlan(m: Mensaje, persona: boolean, aprobado = false) {
  m.estado = 'ejecutando';
  const r = [],
    lecturas: Promise<string>[] = [];
  for (const a of m.acciones || []) {
    try {
      r.push(await ejecutar(a as Recibida, m, lecturas, persona, aprobado));
    } catch (e) {
      r.push((e as Error).message);
    }
  }
  m.resultados = r;
  m.estado = 'ejecutada';
  guardar();
  emitir('todo');
  emitir('planificar');
  if (lecturas.length) entregarLecturas(lecturas);
}
