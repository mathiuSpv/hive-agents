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
import { buscarProy, encolar, escribirle, hijos, nombrar, sumarMensaje, tarea } from '../dominio/tareas.ts';
import { D } from '../puente/escritorio.ts';
import { detener } from './agentes.ts';
import type { Escalacion, Mensaje, Modelo, Tarea } from '../dominio/tipos.ts';
import { sinManejar, type Recibida } from '../dominio/acciones.ts';
import { abrirArchivos } from './archivos.ts';
import { artifactParaChad, leerArtifacts } from './artifacts.ts';
import { avisar } from './avisos.ts';
import { cerrar, marcarHecha } from './cierre.ts';
import { aPersona, permiso, responderEsc } from './consultas.ts';
import { crearEfimera, detenerEfimera, finalizarEfimera, reintentarEfimera } from './efimeras.ts';
import { avisarFaltantes, cargarRoles, entornoPara } from './entornos.ts';
import { entregarLecturas, leerExterna } from './externas.ts';
import { guardar } from './guardado.ts';
import { loginListo, pedirLogin } from './sesiones.ts';

const ES_SUYA = 'Eso lo contesta la persona: en un turno automático no se responde por ella.';
/** Devuelve 'ok' o el motivo por el que no se pudo, para mostrarlo en el chat. */
async function ejecutar(a: Recibida, m: Mensaje, lecturas: Promise<string>[], persona: boolean): Promise<string> {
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
      const nq = (v: unknown) =>
          String(v || '')
            .toLowerCase()
            .replace(/\s+/g, ' ')
            .trim(),
        ya = (S.okOrq || []).find(o => o.estado === 'abierta' && nq(o.que) === nq(que));
      if (ya) {
        ya.como = String(a.como || ya.como || '');
        ya.t = Date.now();
        (m.oks ||= []).push(ya.id);
        return 'ok (ya estaba pedido; sigue esperando el OK de la persona)';
      }
      const o = { id: uid(), que, como: String(a.como || ''), estado: 'abierta' as const, t: Date.now() };
      (S.okOrq || (S.okOrq = [])).push(o);
      (m.oks ||= []).push(o.id);
      avisar('El Orquestador pide tu OK: ' + que);
      return 'ok';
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
      }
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
      const titulo = String(a.titulo || '').trim();
      if (!titulo) return 'Falta el título.';
      const ticket = String(a.ticket || '').replace(/\D/g, '');
      const now = Date.now();
      S.tareas.push({
        id: uid(),
        nombre: nombrar(),
        ...(a.nombre ? { alias: String(a.nombre).trim().slice(0, 40) } : {}),
        titulo,
        detalle: String(a.detalle || ''),
        proyectoId: p.id,
        rol: rolesDe(entProy(p)).some(r => r.n === a.rol) ? (a.rol as string) : 'general',
        ticket,
        usarWt: !!a.worktree && !!ticket,
        modelo: MOD.includes(a.modelo as Modelo) ? (a.modelo as Modelo) : '',
        prio: esPrio(a.prioridad) ? a.prioridad : 'normal',
        estado: a.iniciar ? 'encola' : 'nueva',
        creada: now,
        act: now,
        colaT: now,
        origen: 'orquestador'
      });
      return a.worktree && !ticket ? 'Creada sin worktree: falta el ticket.' : 'ok';
    }
    case 'iniciar':
      if (e) return reintentarEfimera(e) ? 'ok' : 'Esa Ephemeral task no está para reintentar.';
      if (!t) return 'No existe la tarea.';
      // Un mensaje del mismo plan pudo ponerla en la cola antes.
      if (t.estado === 'encola') return 'ok';
      // Sin sesión y esperando: se cerró la app mientras leía un artifact.
      if (!['nueva', 'interrumpida'].includes(t.estado) && (t.sesion || t.estado !== 'esperando')) return 'No está para iniciar.';
      encolar(t);
      return 'ok';
    case 'detener':
      return (e ? detenerEfimera(e) : detener(t)) ? 'ok' : 'No está trabajando.';
    case 'mensaje': {
      if (e) return 'Es una Ephemeral task: no recibe mensajes.';
      if (!t) return 'No existe la tarea.';
      const texto = String(a.texto || '').trim();
      if (!texto) return 'Falta el texto.';
      if (t.estado === 'curso') return 'Está trabajando: probá cuando termine el turno.';
      if (!t.sesion && ['revisar', 'hecha'].includes(t.estado)) return 'La tarea nunca arrancó y ya no está para iniciar.';
      const x = escDe(t.id);
      if (x && ajena(x)) return ES_SUYA;
      if (x) cerrarEsc(x, texto, 'vos');
      if (t.sesion && t.estado !== 'encola') escribirle(t, texto);
      else sumarMensaje(t, texto);
      return 'ok';
    }
    case 'hecha': {
      if (e) return 'Es una Ephemeral task: se cierra con finalizar_ephemeral.';
      if (!t) return 'No existe la tarea.';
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
        t.estado = 'esperando';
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
/** persona: el plan sale de un mensaje de la persona o ella lo confirmó. Si no, pudo influirlo algo leído de afuera o de un agente. */
export async function ejecutarPlan(m: Mensaje, persona: boolean) {
  m.estado = 'ejecutando';
  const r = [],
    lecturas: Promise<string>[] = [];
  for (const a of m.acciones || []) {
    try {
      r.push(await ejecutar(a as Recibida, m, lecturas, persona));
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
