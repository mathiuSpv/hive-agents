// Actividad de una tarea, paso por paso.
import { esc } from '../base/texto.ts';
import { fecha, hora } from '../base/tiempo.ts';
import { legible } from '../dominio/bloques.ts';
import { escDe } from '../dominio/escalaciones.ts';
import { S, vivos } from '../dominio/estado.ts';
import { cat } from '../dominio/eventos.ts';
import { relp } from '../dominio/tareas.ts';
import { cuerpoMd, enCola, globo, tarjetaEsc, textoLargo, vacio, vivo } from './conversacion.ts';
import { FIL, ICO, NOM } from './dibujos.ts';
import type { Entrada, Novedad, Tarea } from '../dominio/tipos.ts';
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
/** Quién escribió lo que recibió el agente. La persona no lleva nombre, igual que en el chat del Orquestador. */
function quienYo(s: string, n: number): { quien?: string; nota?: string; auto?: boolean; texto?: string } {
  const m = /^Mensaje de ([^:\n]{1,60}):\s*/.exec(s);
  if (m) return { quien: m[1], texto: s.slice(m[0].length) };
  if (/^\(Mensaje automático|^El comité|^🐝|^La persona quiere cerrar/.test(s)) return { quien: 'HiveAgents', auto: true };
  return n === 1 ? { quien: 'Vos', nota: 'pedido inicial' } : {};
}
const nombre = (t: Tarea) => t.nombre || 'Agente';
/** Una entrada: i es su posición y n el número de turno. */
function ev(e: Entrada, i: number, n: number, t: Tarea) {
  const dk = (id: string) => `data-k="${esc(id)}"${ui.abiertos.has(id) ? ' open' : ''}`;
  if (e.k === 'yo') {
    const q = quienYo(e.s || '', n);
    return `<div class="turno">Turno ${n}${e.t ? ' · ' + fecha(e.t) : ''}</div>${globo({ de: 'vos', quien: q.quien, nota: q.nota, clase: q.auto ? 'auto' : '', cuerpo: textoLargo(q.texto ?? (e.s || ''), t.id + ':y' + i) })}`;
  }
  if (e.k === 'txt') return globo({ de: 'agente', quien: nombre(t), t: e.t, cuerpo: cuerpoMd(legible(e.s)) });
  if (e.k === 'den') return globo({ de: 'sistema', clase: 'al', t: e.t, cuerpo: `🔒 Bloqueado: te pide OK <code>${esc(e.s)}</code>` });
  if (e.k === 'fin' || e.k === 'sis') return globo({ de: 'sistema', t: e.t, cuerpo: esc(e.s) });
  const c = cat(e.tool),
    id = 'd' + (e.id || i),
    tm = e.t ? `<time>${hora(e.t)}</time>` : '';
  return `<div class="ev k-${c}${e.err ? ' bad' : ''}"><span class="ic">${ICO[c] || ICO.other}</span><div class="eb"><div class="erow"><b>${esc(e.tool === 'Write' ? 'Escribió' : NOM[c] || e.tool || 'Herramienta')}</b><code>${esc(objeto(e, t))}</code>${tm}</div><details ${dk(id)}><summary>${c === 'edit' ? 'Ver cambio' : c === 'cmd' ? 'Ver comando y salida' : 'Ver detalle'}</summary>${cuerpo(e)}</details></div></div>`;
}
/** Avisos de su loop o su workflow (🔁, 🧩), entre los mensajes. */
const avisos = (t: Tarea) => (S.feed || []).filter(f => f.id === t.id && (f.s.startsWith('🔁') || f.s.startsWith('🧩')));
const aviso = (f: Novedad) => globo({ de: 'sistema', clase: f.k === 'al' ? 'al' : '', t: f.t, cuerpo: esc(f.s) });
/** Solo los avisos: un workflow que no abrió una sesión propia no tiene conversación. */
export function soloAvisos(t: Tarea) {
  const A = avisos(t);
  return A.length ? `<div class="tml">${A.map(aviso).join('')}</div>` : '';
}
/** Lo último que hizo, para el globo de "Trabajando". */
function ultimo(v: Entrada[], t: Tarea) {
  const e = v.at(-1);
  if (!e) return 'Arrancando…';
  if (e.k === 'tool') return `${e.tool === 'Write' ? 'Escribió' : NOM[cat(e.tool)] || e.tool || 'Herramienta'} ${objeto(e, t)}`;
  if (e.k === 'yo') return 'Leyendo el pedido…';
  return String(legible(e.s)).replace(/\s+/g, ' ').slice(0, 180);
}
/** Lo que todavía no le llegó: el pedido de una tarea sin arrancar o lo que le escribieron para el próximo turno. */
function pendiente(t: Tarea) {
  if (!t.sesion && !vivos.get(t.id)?.length && t.detalle && ['nueva', 'encola'].includes(t.estado))
    return globo({ de: 'vos', clase: 'cola', quien: 'Vos', nota: 'pedido inicial', cuerpo: textoLargo(t.detalle, t.id + ':pedido'), pie: enCola(t.estado === 'encola' ? 'en cola: lo recibe al arrancar' : 'lo recibe al arrancar') });
  // Puede juntar lo que escribió la persona con avisos de HiveAgents. El autor sale del principio: si arranca con un aviso, va como HiveAgents; si no se sabe, como pendiente.
  if (t.mensaje) {
    const q = quienYo(t.mensaje, 0),
      auto = q.auto || /^(La verificación |Respuesta de |Seguí con la tarea)/.test(t.mensaje);
    return globo({ de: 'vos', clase: 'cola' + (auto ? ' auto' : ''), quien: auto ? 'HiveAgents' : q.quien || 'Pendiente', cuerpo: textoLargo(q.texto ?? t.mensaje, t.id + ':pend'), pie: enCola(t.estado === 'curso' ? 'lo recibe cuando termine este turno' : 'lo recibe en el próximo turno') });
  }
  return '';
}
/** El permiso o la consulta que espera a la persona, con sus botones. */
function espera(t: Tarea) {
  const x = escDe(t.id);
  if (!x || x.nivel !== 'vos') return '';
  return globo({ de: 'agente', quien: nombre(t), t: x.creada, nota: x.tipo === 'permiso' ? 'pide permiso' : 'pregunta', clase: 'pide', cuerpo: tarjetaEsc(x) });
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
  const f = filtros[ui.filtro],
    charla = ui.filtro === 'todo' || ui.filtro === 'msg';
  let n = 0;
  const it: [Entrada, number, number][] = [];
  v.forEach((e, i) => {
    if (e.k === 'yo') n++;
    if (f(e)) it.push([e, i, n]);
  });
  const vis = it.slice(-ui.limite);
  // Los avisos van en orden de llegada; los anteriores a lo que se ve quedan ocultos con eso.
  const A = charla ? avisos(t).filter(a => it.length === vis.length || a.t >= (vis[0]?.[0].t || 0)) : [];
  const h: string[] = [];
  for (const [e, i, k] of vis) {
    while (A.length && e.t && A[0]!.t < e.t) h.push(aviso(A.shift()!));
    h.push(ev(e, i, k, t));
  }
  h.push(...A.map(aviso));
  if (charla) h.push(pendiente(t));
  if (charla || ui.filtro === 'bloq') h.push(espera(t));
  if (charla && t.estado === 'curso') h.push(vivo({ estado: 'Trabajando', cuerpo: `<div class="ult">${esc(ultimo(v, t))}</div>` }));
  const html = h.join('');
  return `<div class="fil">${FIL.map(([k, i, l]) => `<button data-a="filtro" data-id="${k}" class="${ui.filtro === k ? 'on' : ''}" title="${l}" aria-label="${l}">${i}</button>`).join('')}</div>${it.length > vis.length ? `<button class="mas" data-a="mas">Mostrar ${Math.min(250, it.length - vis.length)} anteriores</button>` : ''}${html ? `<div class="tml">${html}</div>` : vacio(v.length ? 'Nada con este filtro.' : 'Sin actividad todavía. Cuando el empleado arranque, cada paso aparece acá.')}`;
}
