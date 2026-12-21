// Resumen de una tarea: cadena de consulta, métricas, archivos, consultas y datos.
import { rutaLocal } from '../base/rutas.ts';
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { dur, fecha, hora, num, rel } from '../base/tiempo.ts';
import { ESTADOS } from '../dominio/constantes.ts';
import { decis } from '../dominio/decisiones.ts';
import { escDe, nomNivel, quienEsc, txtVotos } from '../dominio/escalaciones.ts';
import { distroEn, entDe, nomEnt } from '../dominio/entornos.ts';
import { S, rolesDe, vivos } from '../dominio/estado.ts';
import { cat, descItem } from '../dominio/eventos.ts';
import { agente, archivos, hijos, linaje, pasoDe, proy, relp, tarea } from '../dominio/tareas.ts';
import type { Escalacion, Tarea } from '../dominio/tipos.ts';
import { ICO } from './dibujos.ts';

export function cadena(t: Tarea) {
  const x = escDe(t.id);
  // A un paso de un workflow no le contesta nadie antes del Orquestador o de la persona.
  const L = pasoDe(t) ? [t] : [t, ...linaje(t)];
  const N: [nombre: string, papel: string, icono: string][] = [
    ...L.map((u, i): [string, string, string] => [
      u.nombre || 'Empleado',
      i === 0 ? u.rol || 'general' : i === 1 ? 'responsable' : 'coordina',
      'emp'
    ]),
    ['Vos', 'decisión final', 'vos']
  ];
  const V = N.length - 1;
  let pos = -1,
    cap;
  const sub = N.map(n => n[1]),
    pas = N.map(() => 0);
  if (x) {
    pos =
      x.nivel === 'jefe'
        ? Math.max(
            1,
            L.findIndex(u => u.id === x.con)
          )
        : V;
    pas[0] = 1;
    sub[0] = x.tipo === 'permiso' ? 'pidió permiso' : 'preguntó';
    for (let j = 1; j < pos; j++) {
      pas[j] = 1;
      sub[j] = x.tipo === 'permiso' ? 'no interviene' : 'subió';
    }
    sub[pos] = pos === V ? 'te toca' : 'la tiene';
    cap =
      x.tipo === 'permiso'
        ? `Pide permiso para ${x.items.length === 1 ? 'una acción' : x.items.length + ' acciones'}. Lo respondés en el chat o en 🔔.`
        : `“${x.pregunta}”`;
  } else {
    if (t.estado === 'curso') {
      pos = 0;
      sub[0] = 'trabajando';
    }
    const r = S.esc.filter(e => e.tareaId === t.id && e.estado === 'resuelta').sort((a, b) => (b.cerrada || 0) - (a.cerrada || 0))[0];
    cap = r
      ? `Última consulta ${rel(r.cerrada)}: ${r.tipo === 'permiso' ? (r.respuesta === 'aprobado' ? 'aprobaste un permiso' : 'rechazaste un permiso') : `respondió ${r.por}`}.`
      : 'Sin consultas todavía. Si se traba, la consulta sube por esta cadena.';
  }
  const pulso = (j: number) => j === pos && (x?.enRuta || (j === 0 && t.estado === 'curso'));
  const eq = hijos(t).filter(h => !pasoDe(h));
  return `<div class="pan"><h3>Cadena de consulta</h3><div class="chain">${N.map((n, j) => `${j ? `<span class="ln${pos > 0 && j <= pos ? ' pas' : ''}"></span>` : ''}<div class="nd${pas[j] ? ' pas' : ''}${j === pos ? ' now' + (j === V ? ' al' : '') : ''}${pulso(j) ? ' pulse' : ''}"><i>${ICO[n[2]]}</i><b>${esc(n[0])}</b><small>${esc(sub[j])}</small></div>`).join('')}</div><p class="cap">${esc(cap)}</p>${eq.length ? `<h3>Su equipo</h3><ul class="eqp">${eq.map(h => `<li><button data-a="abrir" data-id="${esc(h.id)}">${esc(agente(h))}</button> <span class="hint">${esc(h.titulo)} · ${esc(ESTADOS.find(e => e[0] === h.estado)?.[1] || h.estado)}</span></li>`).join('')}</ul>` : ''}</div>`;
}
export function metricas(t: Tarea) {
  const v = vivos.get(t.id) || [];
  const tools = v.filter(e => e.k === 'tool');
  const ed = new Set<string>();
  tools.forEach(e => {
    const f = e.input?.file_path || e.input?.notebook_path;
    if (f && cat(e.tool) === 'edit') ed.add(f);
  });
  const m = t.met || {};
  const T = [
    [m.turnos || 0, 'turnos'],
    [dur(m.durMs), 'trabajando'],
    [tools.length, 'pasos'],
    [ed.size, 'archivos editados'],
    [tools.filter(e => cat(e.tool) === 'cmd').length, 'comandos'],
    [S.esc.filter(x => x.tareaId === t.id).length, 'consultas']
  ];
  return `<div class="tiles">${T.map(([b, s]) => `<div class="tl"><b>${esc(b)}</b><span>${s}</span></div>`).join('')}</div>`;
}
export function tablaArch(t: Tarea) {
  const L = archivos(t);
  if (!L.length && t.flujo) return '<p class="vac">Cada paso tiene los suyos: abrilo desde la lista de pasos.</p>';
  if (!L.length) return '<p class="vac">Todavía no leyó ni editó archivos.</p>';
  const distro = distroEn(entDe(t)),
    enHive = (f: string) => (distro && rutaLocal(f, distro)) || f;
  const mx = Math.max(1, ...L.map(a => a.e));
  return `<div class="ftab"><table><thead><tr><th>Archivo</th><th>Ediciones</th><th class="n">Lecturas</th><th class="n">Último</th><th></th></tr></thead><tbody>${L.map(a => `<tr><td class="mono">${esc(relp(a.f, t))}</td><td><span class="bar"><i style="width:${Math.round((a.e / mx) * 90)}px"></i>${a.e}</span></td><td class="n">${a.l}</td><td class="n">${hora(a.u)}</td><td><button data-a="mostrar" data-id="${esc(enHive(a.f))}">Mostrar</button></td></tr>`).join('')}</tbody></table></div>`;
}
function pasosEsc(x: Escalacion) {
  const L = [`<li><b>Empleado</b><span>${x.tipo === 'permiso' ? 'pidió permiso' : 'preguntó'} ${rel(x.creada)}</span></li>`];
  (x.trail || []).forEach(r =>
    L.push(
      `<li><b>${esc(nomNivel(r.nivel, r.quien))}</b><span>${r.decision === 'responder' ? 'respondió: ' + esc(r.respuesta) : 'escaló: ' + esc(r.motivo || 'no pudo decidir')}</span></li>`
    )
  );
  if (x.estado === 'abierta')
    L.push(
      `<li><b>${esc(nomNivel(x.nivel, tarea(x.con)?.nombre))}</b><span>${x.enRuta ? 'pensando…' : x.nivel === 'vos' ? 'falta tu respuesta (chat o 🔔)' : 'en espera'}</span></li>`
    );
  else if (!(x.trail || []).some(r => r.decision === 'responder'))
    L.push(
      `<li><b>Vos</b><span>${x.tipo === 'permiso' ? (x.respuesta === 'aprobado' ? 'aprobaste' : 'rechazaste') : 'respondiste: ' + esc(x.respuesta)} ${rel(x.cerrada)}</span></li>`
    );
  return L.join('');
}
export function consultas(t: Tarea) {
  const xs = S.esc.filter(x => x.tareaId === t.id).sort((a, b) => b.creada - a.creada);
  if (!xs.length) return '<p class="vac">Sin consultas. Cuando el empleado escale algo o pida un permiso, queda acá con todo su recorrido.</p>';
  return xs
    .map(
      x =>
        `<article class="pan"><div class="erow"><b>${x.tipo === 'permiso' ? 'Permiso' : 'Consulta'}</b><span class="bd${x.estado === 'abierta' ? (x.nivel === 'vos' ? ' al' : ' run') : ''}">${x.estado === 'abierta' ? quienEsc(x) : 'Resuelta'}</span><time>${fecha(x.creada)}</time></div>${x.tipo === 'permiso' ? x.items.map(i => `<code class="cmd">${esc(descItem(i))}</code>`).join('') : `<div class="eq md">${md(x.pregunta)}</div>${x.contexto ? `<div class="ex md">${md(x.contexto)}</div>` : ''}`}${x.critica ? `<div class="ex">⚠️ Crítica: ${esc(x.critica)}</div>` : ''}${x.votos?.length ? `<div class="ex md">${md(txtVotos(x))}</div>` : ''}<ol class="qs">${pasosEsc(x)}</ol></article>`
    )
    .join('');
}
export function decPanel(t: Tarea) {
  const p = proy(t.proyectoId),
    L = decis(t.proyectoId);
  return `<div class="pan"><h3>Decisiones de ${esc(p.nombre)}</h3>${L.length ? `<ol class="dec">${L.map(d => `<li>${esc(d.txt)} <span class="hint">${esc(rel(d.t))}</span></li>`).join('')}</ol>` : '<p class="hint">Todavía ninguna. Se guardan solas cuando respondés una consulta, o pedíselas al Orquestador.</p>'}</div>`;
}
export function detalles(t: Tarea) {
  const p = proy(t.proyectoId);
  const m = t.met || {};
  const rd = rolesDe(entDe(t)).find(r => r.n === t.rol)?.d;
  return `<div class="vis"><div class="pan"><h3>Pedido</h3><div class="md">${md(t.detalle || '(sin detalle)')}</div></div>${t.mensaje ? `<div class="pan"><h3>Mensaje pendiente</h3><div class="md">${md(t.mensaje)}</div></div>` : ''}<div class="pan"><h3>Datos</h3><dl><dt>Proyecto</dt><dd>${esc(p.nombre)}</dd><dt>Agente</dt><dd>${esc(agente(t))}${rd ? `<br><span class="hint">${esc(rd)}</span>` : ''}</dd><dt>Carpeta</dt><dd class="mono">${esc(t.worktree || p.path)}</dd>${entDe(t) === 'windows' ? '' : `<dt>Entorno</dt><dd>${esc(nomEnt(entDe(t)))}</dd>`}${t.rama ? `<dt>Rama</dt><dd class="mono">${esc(t.rama)}</dd>` : ''}<dt>Modelo</dt><dd>${esc(t.modelo || S.config.mEmp)}</dd><dt>Sesión</dt><dd class="mono">${esc(t.sesion || 'todavía no arrancó')}</dd><dt>Creada</dt><dd>${fecha(t.creada)}</dd><dt>Última actividad</dt><dd>${fecha(t.act)}</dd><dt>Tiempo trabajando</dt><dd>${dur(m.durMs)}</dd><dt>Tokens generados</dt><dd>${num(m.tokOut)}</dd><dt>Tokens leídos</dt><dd>${num(m.tokIn)}</dd></dl><div class="bt"><button class="ib" data-a="carpeta" data-id="${esc(t.id)}" title="Abrir carpeta" aria-label="Abrir carpeta">📂</button>${t.sesion ? `<button class="ib" data-a="copiar" data-id="${esc(t.id)}" title="Copiar id de sesión" aria-label="Copiar id de sesión">📋</button><button class="ib" data-a="terminal" data-id="${esc(t.id)}" title="Seguir esta sesión en una terminal" aria-label="Abrir en terminal">⌨️</button>` : ''}</div></div></div>`;
}
