// Actividad de una tarea, paso por paso.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { fecha, hora } from '../base/tiempo.ts';
import { legible } from '../dominio/bloques.ts';
import { vivos } from '../dominio/estado.ts';
import { cat } from '../dominio/eventos.ts';
import { relp } from '../dominio/tareas.ts';
import { FIL, ICO, NOM } from './dibujos.ts';
import type { Entrada, Tarea } from '../dominio/tipos.ts';
import { ui, type Filtro } from './ui.ts';

function objeto(e: Entrada, t: Tarea) {
  const i = e.input || {};
  const f = i.file_path || i.notebook_path;
  if (f) return relp(f, t);
  const v = i.command || i.pattern || i.description || i.url || i.query || i.prompt || '';
  return v ? String(v).split('\n')[0].slice(0, 160) : e.s || '';
}
function cuerpo(e: Entrada) {
  const i = e.input || {};
  let h = '';
  if (i.old_string != null || i.new_string != null) h += `<pre class="del">${esc(i.old_string)}</pre><pre class="add">${esc(i.new_string)}</pre>`;
  else if (Array.isArray(i.edits))
    h += i.edits
      .slice(0, 12)
      .map(d => `<pre class="del">${esc(d.old_string)}</pre><pre class="add">${esc(d.new_string)}</pre>`)
      .join('');
  else if (i.content != null) h += `<pre class="add">${esc(i.content)}</pre>`;
  else if (i.command) h += `<pre>${esc(i.command)}</pre>`;
  else if (Object.keys(i).length) h += `<pre>${esc(JSON.stringify(i, null, 1))}</pre>`;
  if (e.out != null)
    h += `<p class="lbl">${e.err ? 'Resultado con error' : 'Resultado'}</p><pre class="${e.err ? 'bad' : ''}">${esc(e.out || '(vacío)')}</pre>`;
  return h || '<p class="lbl">Sin más detalle.</p>';
}
function quienYo(s: string, n: number) {
  const m = /^Mensaje de ([^:\n]{1,60}):/.exec(s);
  if (m) return esc(m[1]);
  if (/^\(Mensaje automático|^El comité|^🐝|^La persona quiere cerrar/.test(s)) return 'HiveAgents';
  return n === 1 ? 'Vos · pedido inicial' : 'Vos';
}
/** Una entrada: i es su posición y n el número de turno. */
function ev(e: Entrada, i: number, n: number, t: Tarea) {
  const tm = e.t ? `<time>${hora(e.t)}</time>` : '';
  const dk = (id: string) => `data-k="${esc(id)}"${ui.abiertos.has(id) ? ' open' : ''}`;
  if (e.k === 'yo') {
    const id = 'y' + i;
    const s = e.s || '';
    return `<li class="turno">Turno ${n}${e.t ? ' · ' + fecha(e.t) : ''}</li><li class="ev yo"><span class="ic">${ICO.yo}</span><div class="eb"><div class="erow"><b>${quienYo(s, n)}</b>${tm}</div>${s.length > 420 ? `<div class="msg">${esc(s.slice(0, 300))}…</div><details ${dk(id)}><summary>Ver completo</summary><div class="msg">${esc(s)}</div></details>` : `<div class="msg">${esc(s)}</div>`}</div></li>`;
  }
  if (e.k === 'txt')
    return `<li class="ev txt"><span class="ic">${ICO.txt}</span><div class="eb"><div class="erow"><b>${esc(t?.nombre || 'Agente')}</b>${tm}</div><div class="msg md">${md(legible(e.s))}</div></div></li>`;
  if (e.k === 'den')
    return `<li class="ev den"><span class="ic">${ICO.den}</span><div class="eb"><div class="erow"><b>Bloqueado: te pide OK</b>${tm}</div><code>${esc(e.s)}</code></div></li>`;
  if (e.k === 'fin' || e.k === 'sis')
    return `<li class="ev fin"><span class="ic">${ICO.fin}</span><div class="eb"><div class="erow"><b>${esc(e.s)}</b>${tm}</div></div></li>`;
  const c = cat(e.tool),
    id = 'd' + (e.id || i);
  return `<li class="ev ${c}${e.err ? ' bad' : ''}"><span class="ic">${ICO[c] || ICO.other}</span><div class="eb"><div class="erow"><b>${esc(e.tool === 'Write' ? 'Escribió' : NOM[c] || e.tool || 'Herramienta')}</b><code>${esc(objeto(e, t))}</code>${tm}</div><details ${dk(id)}><summary>${c === 'edit' ? 'Ver cambio' : c === 'cmd' ? 'Ver comando y salida' : 'Ver detalle'}</summary>${cuerpo(e)}</details></div></li>`;
}
export function actividad(t: Tarea) {
  const v = vivos.get(t.id) || [];
  const filtros: Record<Filtro, (e: Entrada) => unknown> = {
    todo: () => true,
    msg: e => e.k === 'txt' || e.k === 'yo',
    arch: e => e.k === 'tool' && ['edit', 'read'].includes(cat(e.tool)),
    cmd: e => e.k === 'tool' && cat(e.tool) === 'cmd',
    bloq: e => e.k === 'den' || e.err
  };
  const f = filtros[ui.filtro];
  let n = 0;
  const it: [Entrada, number, number][] = [];
  v.forEach((e, i) => {
    if (e.k === 'yo') n++;
    if (f(e)) it.push([e, i, n]);
  });
  const vis = it.slice(-ui.limite);
  return `<div class="fil">${FIL.map(([k, i, l]) => `<button data-a="filtro" data-id="${k}" class="${ui.filtro === k ? 'on' : ''}" title="${l}" aria-label="${l}">${i}</button>`).join('')}</div>${it.length > vis.length ? `<button class="mas" data-a="mas">Mostrar ${Math.min(250, it.length - vis.length)} anteriores</button>` : ''}${vis.length ? `<ul class="tml">${vis.map(([e, i, k]) => ev(e, i, k, t)).join('')}</ul>` : `<p class="vac">${v.length ? 'Nada con este filtro.' : 'Sin actividad todavía. Cuando el empleado arranque, cada paso aparece acá.'}</p>`}`;
}
