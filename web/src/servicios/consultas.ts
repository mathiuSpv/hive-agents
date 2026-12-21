// Recorrido de las consultas y permisos de los agentes: responsable, panel, Orquestador o la persona.
import { emitir } from '../base/bus.ts';
import { uid } from '../base/texto.ts';
import { feed } from '../dominio/chat.ts';
import { ROLES_PANEL } from '../dominio/constantes.ts';
import { decisionDeEsc } from '../dominio/decisiones.ts';
import { cerrarEsc, chatEsc } from '../dominio/escalaciones.ts';
import { lugarDe } from '../dominio/entornos.ts';
import { S } from '../dominio/estado.ts';
import { descItem, regla } from '../dominio/eventos.ts';
import { panelMods, usaPanel } from '../dominio/limites.ts';
import { basePanel } from '../dominio/prompts.ts';
import { esComando, publica } from '../dominio/publicar.ts';
import { aBandeja, agente, encolar, jefeActivo, jefeDe, loopDe, pasoDe, tarea } from '../dominio/tareas.ts';
import { avisar } from './avisos.ts';
import { guardar } from './guardado.ts';
import { votar } from './lectura.ts';
import type { Consulta, Escalacion, Permiso, Tarea, VotoPanel } from '../dominio/tipos.ts';

type Nueva<T extends Escalacion> = Pick<T, 'tipo' | 'nivel'> & Partial<Omit<T, 'id' | 'tareaId' | 'estado'>>;

/** Le deja la consulta al responsable (x.con). Si no está activo, va a la persona. */
function pasarAJefe(x: Consulta) {
  const t = tarea(x.tareaId),
    j = tarea(x.con);
  if (!t) return;
  if (!j || pasoDe(t) || ['hecha', 'interrumpida'].includes(j.estado)) {
    x.nivel = 'vos';
    x.con = null;
    chatEsc(x);
    avisar('Consulta para vos: ' + x.pregunta);
    feed(t, 'al', 'Necesita tu respuesta: ' + x.pregunta);
    return;
  }
  aBandeja(
    j,
    'consulta',
    `Consulta ${x.id.slice(0, 8)} de ${agente(t)} ("${t.titulo}"):\nPregunta: ${x.pregunta}\nContexto: ${x.contexto || '-'}${x.opciones?.length ? '\nOpciones: ' + x.opciones.join(' | ') : ''}`
  );
  feed(t, 'wt', 'Consulta a ' + agente(j) + ': ' + x.pregunta);
}
export function subirEsc(x: Consulta, t: Tarea) {
  x.trail.push({ nivel: 'jefe', quien: t.nombre, decision: 'escalar', motivo: 'subió la consulta' });
  const j = pasoDe(t) ? null : jefeDe(t);
  x.con = j?.id || null;
  if (j) pasarAJefe(x);
  else aPersonaOChad(x);
}
export function nuevaEsc<T extends Escalacion>(t: Tarea, o: Nueva<T>) {
  const x = { id: uid(), tareaId: t.id, estado: 'abierta', trail: [], opciones: [], creada: Date.now(), ...o } as unknown as T;
  S.esc.push(x);
  if (x.nivel === 'jefe' && x.tipo === 'consulta') pasarAJefe(x);
  if (x.nivel === 'vos') aPersonaOChad(x);
  return x;
}
export function aPersona(x: Escalacion) {
  const t = tarea(x.tareaId);
  x.nivel = 'vos';
  chatEsc(x);
  avisar(x.tipo === 'permiso' ? `Pide permiso: ${t?.titulo || ''}` : `Consulta para vos: ${x.pregunta}`);
  guardar();
  emitir('todo');
}
function aPersonaOChad(x: Escalacion) {
  if (x.tipo === 'consulta' && usaPanel(x)) return panel(x);
  if (S.config.autoChad === false) return aPersona(x);
  x.nivel = 'chad';
  guardar();
  setTimeout(() => emitir('triar'), 50);
}
export function aCritica(x: Consulta, motivo: string) {
  const t = tarea(x.tareaId),
    j = t && jefeActivo(t);
  x.critica = motivo;
  x.con = null;
  x.trail.push({ nivel: 'gestos', decision: 'escalar', motivo: 'crítica: ' + motivo });
  if (t) feed(t, 'al', 'Consulta crítica para vos: ' + x.pregunta);
  if (t && j)
    aBandeja(j, 'fin', `Aviso: ${agente(t)} le consultó directo a la persona por ser crítica (${motivo}): ${x.pregunta}`);
  aPersona(x);
}
export async function panel(x: Consulta) {
  const t = tarea(x.tareaId);
  if (!t || x.enRuta) return;
  const lugar = lugarDe(t),
    M = panelMods(),
    n = M.length,
    R = (i: number) => ROLES_PANEL[i % ROLES_PANEL.length]!;
  x.nivel = 'panel';
  x.enRuta = true;
  feed(t, 'wt', 'Consulta al panel (' + n + ' votos): ' + x.pregunta);
  guardar();
  emitir('todo');
  const V: VotoPanel[] = [];
  let ok = false,
    texto = '';
  if (x.opciones?.length >= 2) {
    const ops = x.opciones.map((o, i) => i + 1 + ') ' + o).join('\n');
    const r = await Promise.all(
      M.map((m, i) =>
        votar(
          lugar,
          m,
          basePanel(x, t, R(i)[0], R(i)[1], n) +
            `\nOpciones:\n${ops}\nTerminá con este bloque y nada después:\n\`\`\`voto\n{"opcion": <número de la opción, o null para abstenerte>, "respuesta": "lo que le dirías al agente, concreto", "motivo": "por qué, en una o dos oraciones"}\n\`\`\``
        )
      )
    );
    r.forEach((b, i) => {
      const n = b?.opcion as number,
        k = Number.isInteger(n) && n >= 1 && n <= x.opciones.length ? n : null;
      V.push({
        rol: R(i)[0],
        modelo: M[i]!,
        voto: k ? x.opciones[k - 1]! : null,
        k,
        respuesta: String(b?.respuesta || ''),
        motivo: String(b?.motivo || (b ? '' : 'no respondió')).slice(0, 400)
      });
    });
    ok = V.every(v => v.k && v.k === V[0]!.k);
    texto = ok ? `Opción elegida: ${V[0]!.voto}.\n${V[0]!.respuesta}`.trim() : '';
  } else {
    const b = await votar(
      lugar,
      M[0]!,
      basePanel(x, t, R(0)[0], R(0)[1], n) +
        '\nProponé la respuesta. Terminá con este bloque y nada después:\n```voto\n{"respuesta": "lo que le dirías al agente, concreto, o null para abstenerte", "motivo": "por qué, en una o dos oraciones"}\n```'
    );
    const prop = b && typeof b.respuesta === 'string' && b.respuesta.trim() ? b.respuesta.trim() : null;
    V.push({
      rol: R(0)[0],
      modelo: M[0]!,
      voto: prop ? 'propuso: ' + prop : null,
      motivo: String(b?.motivo || (b ? '' : 'no respondió')).slice(0, 400)
    });
    if (prop) {
      const r = await Promise.all(
        M.slice(1).map((m, i) =>
          votar(
            lugar,
            m,
            basePanel(x, t, R(i + 1)[0], R(i + 1)[1], n) +
              `\nOtro miembro del panel propuso esta respuesta:\n${prop}\nMotivo: ${V[0]!.motivo}\nRevisala por tu cuenta. Terminá con este bloque y nada después:\n\`\`\`voto\n{"aprueba": true, "motivo": "por qué, en una o dos oraciones"}\n\`\`\`\n("aprueba": false si está mal, null para abstenerte.)`
          )
        )
      );
      r.forEach((c, i) =>
        V.push({
          rol: R(i + 1)[0],
          modelo: M[i + 1]!,
          voto: c?.aprueba === true ? 'aprueba' : c?.aprueba === false ? 'rechaza' : null,
          motivo: String(c?.motivo || (c ? '' : 'no respondió')).slice(0, 400)
        })
      );
    }
    ok = !!prop && V.slice(1).every(v => v.voto === 'aprueba');
    texto = ok ? prop! : '';
  }
  x.enRuta = false;
  x.votos = V;
  if (x.estado !== 'abierta' || !S.esc.includes(x)) {
    guardar();
    emitir('todo');
    return;
  }
  if (ok) {
    x.trail.push({ nivel: 'panel', decision: 'responder', respuesta: texto });
    responderEsc(x, texto, 'el panel');
  } else {
    x.trail.push({ nivel: 'panel', decision: 'escalar', motivo: V.some(v => v.voto == null) ? 'alguien se abstuvo' : 'no hubo unanimidad' });
    aPersona(x);
  }
  guardar();
  emitir('todo');
  emitir('planificar');
}
export function responderEsc(x: Consulta, texto: string, quien: string) {
  cerrarEsc(x, texto, quien);
  if (quien === 'la persona') decisionDeEsc(x, texto);
  {
    const tt = tarea(x.tareaId);
    if (tt) feed(tt, 'ok', `Respondió ${quien}: ${texto}`);
  }
  encolar(tarea(x.tareaId), `Respuesta de ${quien} a tu consulta "${x.pregunta}":\n${texto}\n\nSeguí con la tarea.`);
}
/** Lo que preguntó una tarea que ya no existe o ya se cerró no espera más respuesta. */
export function cerrarHuerfanas() {
  for (const x of S.esc)
    if (x.estado === 'abierta') {
      const t = tarea(x.tareaId);
      if (!t || t.estado === 'hecha') cerrarEsc(x, '(tarea cerrada)', 'sistema');
    }
}
/**
 * Si se puede aprobar para todas las vueltas de su loop: solo comandos exactos que no publiquen. Uno con * no sirve, porque en la regla
 * dejaría pasar otros.
 */
export const sirveParaTodas = (x: Escalacion): x is Permiso =>
  x.tipo === 'permiso' && x.estado === 'abierta' && !!loopDe(tarea(x.tareaId)!) && x.items.every(i => esComando(i) && !!i.input.command && !i.input.command.includes('*') && !publica(i));
/** El permiso vale para el turno que sigue o, en un loop, para la vuelta en curso. */
export function permiso(x: Permiso | undefined, ok: boolean, motivo?: string, quien = 'vos', todas = false) {
  if (!x) return;
  const t = tarea(x.tareaId),
    l = t && loopDe(t);
  // Solo lo da la persona, con su botón.
  if (todas && !(ok && quien === 'vos' && sirveParaTodas(x))) return;
  if (todas && l) l.permisos = [...new Set([...(l.permisos || []), ...x.items.map(regla)])];
  cerrarEsc(x, ok ? 'aprobado' : 'rechazado', quien);
  if (!t) return;
  const yo = quien === 'vos';
  feed(
    t,
    ok ? 'ok' : 'wt',
    (ok ? (yo ? 'Aprobaste' : 'El Orquestador aprobó') : yo ? 'Rechazaste' : 'El Orquestador rechazó') +
      ' el permiso' +
      (todas ? ' para todas las vueltas' : '') +
      (!ok && motivo ? ': ' + motivo : '.')
  );
  const lista = x.items.map(descItem).join('\n');
  if (ok)
    encolar(
      t,
      `${yo ? 'La persona' : 'El Orquestador'} aprobó estas acciones para ${todas ? 'todas las vueltas del loop' : t.loop && l ? 'esta vuelta' : 'este turno'}:\n${lista}\nEjecutalas ahora y seguí con la tarea.`,
      x.items.map(regla)
    );
  else
    encolar(
      t,
      `${yo ? 'La persona' : 'El Orquestador'} rechazó:\n${lista}${motivo ? `\nMotivo: ${motivo}` : ''}\nNo las ejecutes. Seguí con lo que se pueda o cerrá el turno explicando qué falta.`
    );
}
