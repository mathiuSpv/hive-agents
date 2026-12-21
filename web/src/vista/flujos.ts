// Workflow en pantalla: la línea de la tarjeta, la franja del detalle y la lista de pasos. Los pasos no tienen tarjeta: se abren desde ahí.
import { esc } from '../base/texto.ts';
import { dur, num } from '../base/tiempo.ts';
import { flujoVivo, listos } from '../dominio/flujo.ts';
import { pasoTxt } from '../dominio/tablero.ts';
import { agente, jefeDe, pasoDe, tarea } from '../dominio/tareas.ts';
import type { Flujo, PasoFlujo, Tarea } from '../dominio/tipos.ts';
import { ui } from './ui.ts';

/** 🧩 2/5 pasos · Corregir el filtro */
export function flujoCorto(t: Tarea, f: Flujo) {
  const en = f.pasos.filter(p => p.estado === 'curso'),
    mal = f.pasos.find(p => p.estado === 'fallo');
  return (
    `🧩 ${listos(f)}/${f.pasos.length} ${f.pasos.length === 1 ? 'paso' : 'pasos'}` +
    (!flujoVivo(t)
      ? ''
      : f.estado === 'pausado'
        ? en.some(p => tarea(p.tareaId)?.estado !== 'interrumpida') ? ' · pausa al terminar' : ' · en pausa'
        : f.estado === 'detenido'
          ? ' · se detuvo' + (mal ? ' en ' + mal.titulo : '')
          : t.frena === 'uso'
            ? ' · espera por uso del plan'
            : en.length ? ' · ' + en.map(p => p.titulo).join(', ') : '')
  );
}
/** Lo que cambia la franja: si no cambió, no se redibuja. */
export const claveFlujo = (t: Tarea) => {
  const f = t.flujo || (pasoDe(t) && jefeDe(t)?.flujo);
  return f && [f.estado, f.motivo, t.frena, ui.quitarArm, f.pasos.map(p => p.estado + (tarea(p.tareaId)?.estado || ''))];
};
export function flujoHtml(t: Tarea) {
  const j = pasoDe(t) && jefeDe(t);
  if (j?.flujo) {
    const i = j.flujo.pasos.findIndex(p => p.tareaId === t.id);
    return `<div class="lp"><div class="lpt"><b>🧩 Paso ${i + 1} de ${j.flujo.pasos.length}</b><span>${esc(estadoDe(j.flujo.pasos[i]!, t))}</span></div><p><span>Workflow:</span> ${esc(j.titulo)}</p><div class="bt"><button data-id="${esc(j.id)}" data-a="abrir" title="Ver todos los pasos">← Ver el workflow</button></div></div>`;
  }
  const f = t.flujo;
  if (!f) return '';
  const id = `data-id="${esc(t.id)}"`,
    b: string[] = [];
  if (flujoVivo(t)) {
    if (f.estado === 'activo') b.push(`<button ${id} data-a="flujoPausar" title="Termina lo que está trabajando y no arranca nada más">⏸ Pausar</button>`);
    else if (!f.pasos.some(p => p.estado === 'fallo')) b.push(`<button class="pri" ${id} data-a="flujoReanudar">▶ Reanudar</button>`);
    b.push(`<button ${id} data-a="flujoCortar" title="Detiene lo que esté trabajando y termina el workflow">${ui.quitarArm === 'flujo:' + t.id ? '⏹ ¿Seguro?' : '⏹ Cortar'}</button>`);
  }
  return `<div class="lp"><div class="lpt"><b>${esc(flujoCorto(t, f))}</b></div>${f.motivo ? `<p class="mot" title="${esc(f.motivo)}">${f.estado === 'terminado' ? 'Terminó' : f.estado === 'detenido' ? 'Se detuvo' : 'En pausa'}: ${esc(f.motivo)}</p>` : ''}${b.length ? `<div class="bt">${b.join('')}</div>` : ''}</div>`;
}
const ICONO: Record<PasoFlujo['estado'], string> = { pendiente: '○', curso: '▶', listo: '✓', fallo: '✕' };
/** Qué hace y, si todavía no puede, a quién espera. */
const estadoDe = (p: PasoFlujo, h?: Tarea) => pasoTxt(p, h) + (p.estado === 'listo' && p.verifica ? ': aprobó' : '') + (p.rechazos ? ` · rechazado ${p.rechazos} ${p.rechazos === 1 ? 'vez' : 'veces'}` : '');
/** Todos los pasos, en el cuerpo del detalle. */
export function pasosHtml(t: Tarea) {
  const f = t.flujo!,
    vivo = !!flujoVivo(t),
    nom = (id: string) => f.pasos.find(p => p.id === id)?.titulo || id;
  const total = { tokOut: t.met?.tokOut || 0, tokIn: t.met?.tokIn || 0 };
  const filas = f.pasos.map((p, i) => {
    const h = tarea(p.tareaId),
      m = h?.met,
      d = `data-id="${esc(t.id)}" data-p="${esc(p.id)}"`,
      seguro = ui.quitarArm === `desde:${t.id}:${p.id}`,
      b: string[] = [];
    total.tokOut += m?.tokOut || 0;
    total.tokIn += m?.tokIn || 0;
    if (vivo && (p.estado === 'fallo' || (p.estado === 'curso' && h?.estado === 'interrumpida'))) b.push(`<button class="pri" ${d} data-a="pasoReintentar" title="Sigue en la misma sesión, sin repetir lo que ya está">↻ Reintentar</button>`);
    if (vivo && h && p.estado !== 'pendiente' && !['encola', 'curso'].includes(h.estado)) b.push(`<button ${d} data-a="pasoDesde" title="Rehace este paso y los que dependen de él, en sesiones nuevas">${seguro ? '⟲ ¿Rehacer este y los que siguen?' : '⟲ Desde acá'}</button>`);
    const datos = [p.escribe ? 'edita' : 'solo lee', p.depende.length && 'después de ' + p.depende.map(nom).join(', '), p.verifica && 'verifica ' + nom(p.verifica)].filter(Boolean).join(' · ');
    return `<li class="ps ${p.estado}"><i aria-hidden="true">${ICONO[p.estado]}</i><div><div class="pst">${h ? `<button data-a="abrir" data-id="${esc(h.id)}" title="Abrir este paso: ${esc(agente(h))}">${i + 1}. ${esc(p.titulo)}</button>` : `<b title="Todavía no arrancó">${i + 1}. ${esc(p.titulo)}</b>`}<span class="psx">${esc(estadoDe(p, h))}</span></div><small>${esc(datos)}</small>${m?.turnos ? `<small>${esc(`${num(m.tokOut)} tokens generados · ${num(m.tokIn)} leídos · ${dur(m.durMs)}`)}</small>` : ''}${h?.error && p.estado === 'fallo' ? `<p class="err">${esc(h.error)}</p>` : ''}${b.length ? `<div class="bt">${b.join('')}</div>` : ''}</div></li>`;
  });
  return `<section class="pan"><h3>Pasos</h3><ol class="pasos">${filas.join('')}</ol>${total.tokOut ? `<p class="hint">Total: ${num(total.tokOut)} tokens generados · ${num(total.tokIn)} leídos</p>` : ''}</section>`;
}
