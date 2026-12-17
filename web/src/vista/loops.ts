// Loop en pantalla: la línea de la tarjeta, la franja del detalle y su solapa con permisos e historial.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { dur, fecha, horaCorta, num } from '../base/tiempo.ts';
import { enEspera, enVuelta, loopVivo, ritmoTxt } from '../dominio/loop.ts';
import type { Loop, Tarea } from '../dominio/tipos.ts';
import { ui } from './ui.ts';

/** 🔁 3/10 · próxima 14:20 */
export const loopCorto = (t: Tarea, l: Loop) =>
  `🔁 ${l.vuelta}/${l.max}` +
  (!loopVivo(t) ? '' : l.estado === 'pausado' ? (enVuelta(l) && t.estado !== 'interrumpida' ? ' · pausa al terminar' : ' · en pausa') : t.frena === 'uso' && enEspera(t) ? ' · espera por uso del plan' : l.proxima ? ' · próxima ' + horaCorta(l.proxima) : '');
/** Lo que cambia la franja: si no cambió, no se redibuja. */
export const claveLoop = (t: Tarea) => t.loop && [t.loop.estado, t.loop.motivo, t.loop.vuelta, t.loop.hist.length, t.loop.max, t.loop.cadaMin, t.loop.proxima, t.frena, ui.quitarArm];

export function loopHtml(t: Tarea) {
  const l = t.loop;
  if (!l) return '';
  const id = `data-id="${esc(t.id)}"`,
    seguro = ui.quitarArm === 'loop:' + t.id,
    b: string[] = [];
  if (loopVivo(t)) {
    if (l.estado === 'pausado') b.push(`<button class="pri" ${id} data-a="loopReanudar">▶ Reanudar</button>`);
    else {
      if (enEspera(t)) b.push(`<button ${id} data-a="loopAhora" title="Arranca la próxima vuelta sin esperar">⏩ Ahora</button>`);
      b.push(`<button ${id} data-a="loopPausar" title="${enVuelta(l) ? 'Termina la vuelta en curso y no arranca otra' : 'No arranca otra vuelta hasta que lo reanudes'}">⏸ Pausar</button>`);
    }
    b.push(`<button ${id} data-a="loopCortar" title="Detiene la vuelta en curso y termina el loop">${seguro ? '⏹ ¿Seguro?' : '⏹ Cortar'}</button>`);
  }
  return `<div class="lp"><div class="lpt"><b>${esc(loopCorto(t, l))}</b><span>${esc(ritmoTxt(l))}</span></div><p title="${esc(l.hasta)}"><span>Hasta que:</span> ${esc(l.hasta.replace(/`/g, ''))}</p>${l.motivo ? `<p class="mot">${l.estado === 'terminado' ? 'Terminó' : 'En pausa'}: ${esc(l.motivo)}</p>` : ''}${b.length ? `<div class="bt">${b.join('')}</div>` : ''}</div>`;
}
/** La solapa Loop del resumen. */
export function loopPanel(t: Tarea) {
  const l = t.loop!,
    P = l.permisos || [],
    sum = (k: 'durMs' | 'tokIn' | 'tokOut') => l.hist.reduce((n, v) => n + v[k], 0);
  return `<div class="pan"><h3>Condición</h3><div class="md">${md(l.hasta)}</div><dl><dt>Ritmo</dt><dd>${esc(ritmoTxt(l))}</dd><dt>Vueltas</dt><dd>${l.vuelta} de ${l.max} como máximo</dd>${l.proxima ? `<dt>Próxima</dt><dd>${fecha(l.proxima)}</dd>` : ''}</dl>${loopVivo(t) ? '<p class="hint">Para cambiar los límites, pedíselo al Orquestador.</p>' : ''}</div>
  <div class="pan"><h3>Permisos para todas las vueltas</h3>${P.length ? `<ul class="lpp">${P.map((p, i) => `<li><code class="cmd">${esc(p)}</code>${loopVivo(t) ? `<button data-a="loopQuitarPermiso" data-id="${esc(t.id)}" data-i="${i}" title="Desde ahora lo vuelve a pedir" aria-label="Quitar el permiso ${esc(p)}">Quitar</button>` : ''}</li>`).join('')}</ul>` : '<p class="hint">Ninguno. Lo que aprobás vale solo para esa vuelta, salvo que elijas "Para todas las vueltas" en 🔔.</p>'}<p class="hint">Push, PR, merge, publicar y deploy están bloqueados dentro del loop.</p></div>
  ${l.notas ? `<div class="pan"><h3>${loopVivo(t) ? 'Notas para la próxima vuelta' : 'Últimas notas'}</h3><div class="md">${md(l.notas)}</div></div>` : ''}
  <div class="ftab lph"><table><thead><tr><th class="n">Vuelta</th><th>Qué pasó</th><th class="n">Terminó</th><th class="n">Duró</th><th class="n">Tokens generados</th><th class="n">Leídos</th></tr></thead><tbody>${[...l.hist].reverse().map(v => `<tr><td class="n">${v.n}</td><td>${v.avance ? '✅' : '➖'} ${esc(v.evidencia || (v.avance ? 'Con avance' : 'Sin avance'))}</td><td class="n">${fecha(v.t)}</td><td class="n">${dur(v.durMs)}</td><td class="n">${num(v.tokOut)}</td><td class="n">${num(v.tokIn)}</td></tr>`).join('') || '<tr><td colspan="6">Todavía no terminó ninguna vuelta.</td></tr>'}${l.hist.length > 1 ? `<tr><td></td><td><b>Total</b></td><td></td><td class="n">${dur(sum('durMs'))}</td><td class="n">${num(sum('tokOut'))}</td><td class="n">${num(sum('tokIn'))}</td></tr>` : ''}</tbody></table></div>`;
}
