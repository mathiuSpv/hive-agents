// Piezas de un chat: las usan el del Orquestador y el de cada tarea, para que se vean y se comporten igual.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { hora } from '../base/tiempo.ts';
import { nomNivel } from '../dominio/escalaciones.ts';
import { descItem } from '../dominio/eventos.ts';
import type { Escalacion, PedidoOk } from '../dominio/tipos.ts';
import { sirveParaTodas } from '../servicios/consultas.ts';
import { tabSug } from './sugerencias.ts';
import { ui } from './ui.ts';

/**
 * Un mensaje. quien, nota y cita son texto: globo() los escapa. cuerpo, botones, pie, antes, clase y attrs son HTML y van
 * tal cual: tienen que venir ya escapados (con esc, md, cuerpoMd o textoLargo), nunca con texto de un agente sin pasar por ahí.
 */
export interface Globo {
  /** vos: lo que escribe la persona, a la derecha. agente: el Orquestador o un agente, a la izquierda. sistema: un aviso de HiveAgents, centrado. */
  de: 'vos' | 'agente' | 'sistema';
  /** Quién lo dice. En un globo de la persona va solo si no es ella. */
  quien?: string;
  t?: number | null;
  /** Lo que sigue a la hora en la cabecera: "✓ respondido". */
  nota?: string;
  /** HTML ya escapado. */
  cuerpo: string;
  /** HTML ya escapado: botones de la cabecera, a la derecha. */
  botones?: string;
  /** HTML ya escapado: lo que va debajo del cuerpo (botones, tarjetas, pasos). */
  pie?: string;
  /** HTML ya escapado: lo que va entre la cabecera y el cuerpo. */
  antes?: string;
  cita?: string;
  /** Clases fijas del código, separadas por espacios. */
  clase?: string;
  /** Atributos extra, ya escapados: data-mid="…". */
  attrs?: string;
}
const cabeza = (g: Globo) => [g.quien?.toUpperCase(), g.t ? hora(g.t) : '', g.nota].filter(Boolean).join(' · ');

/** Un mensaje del chat. */
export function globo(g: Globo) {
  const cl = (g.clase ? ' ' + g.clase : '') + (g.attrs ? `" ${g.attrs}` : '"');
  const cita = g.cita ? `<div class="q">${esc(g.cita)}</div>` : '';
  if (g.de === 'sistema') return `<div class="om sis${cl}><span>${g.cuerpo}</span>${g.t ? `<time>${hora(g.t)}</time>` : ''}${g.pie || ''}</div>`;
  const c = cabeza(g);
  if (g.de === 'vos') return `<div class="om vos${cl}>${c ? `<b class="omh">${esc(c)}</b>` : ''}${cita}${g.cuerpo}${g.pie || ''}</div>`;
  return `<div class="om otro${cl}><b><span>${esc(c)}</span>${g.botones || ''}</b>${g.antes || ''}${cita}${g.cuerpo}${g.pie || ''}</div>`;
}
/** Cuerpo en markdown. */
export const cuerpoMd = (s: string) => `<div class="md">${md(s)}</div>`;
/** Texto tal cual. Si es largo, muestra el principio y el resto se despliega; id recuerda si quedó abierto. */
export function textoLargo(s: string, id: string) {
  if (s.length <= 420) return esc(s);
  return `${esc(s.slice(0, 300))}…<details data-k="${esc(id)}"${ui.abiertos.has(id) ? ' open' : ''}><summary>Ver completo</summary>${esc(s)}</details>`;
}
/** Lo que espera para salir: "⏳ en cola", con un botón para sacarlo si se puede. */
export const enCola = (txt: string, boton = '') => `<span class="enc">⏳ ${esc(txt)}${boton}</span>`;
/** El que contesta está trabajando: "● Pensando" y lo último que hizo. */
export function vivo(o: { estado: string; ayuda?: string; botones?: string; cuerpo: string; clase?: string }) {
  return `<div class="om otro vivo${o.clase ? ' ' + o.clase : ''}" aria-live="polite"><b><span><span class="bd run">${esc(o.estado)}</span>${o.ayuda ? ` <small>${esc(o.ayuda)}</small>` : ''}</span>${o.botones || ''}</b>${o.cuerpo}</div>`;
}
export const vacio = (txt: string) => `<p class="vac">${esc(txt)}</p>`;
/** Un botón por archivo, para abrirlo. */
export const botonesArch = (L: string[]) =>
  `<div class="bt">${L.map(r => `<button data-a="abrirArch" data-id="${esc(r)}" title="${esc(r)}">📄 ${esc(String(r).split(/[\\/]/).pop() || r)}</button>`).join('')}</div>`;

/** Un pedido de OK del Orquestador, igual en el chat y en 🔔. */
export const tarjetaOk = (o: PedidoOk, donde: string) =>
  `<article class="ec"><b class="eh">ORQUESTADOR · ${o.acciones ? 'antes de arrancar' : 'fuera de esta máquina'}</b><div class="eq md">${md(o.que)}</div>${o.como ? `<pre class="cmd">${esc(o.como)}</pre>` : ''}<div class="bt"><button class="pri" data-a="okSi" data-id="${esc(o.id)}" title="Aprobar y ejecutar">✓ Aprobar</button><button data-a="okNo" data-id="${esc(o.id)}" title="Rechazar sin ejecutar">✕ Rechazar</button></div><p class="hint">${donde}</p></article>`;
/**
 * Un permiso o una consulta que espera a la persona. En 🔔 va con la cabecera de la tarea y los campos para el motivo o la
 * respuesta; en el chat de la tarea, sin campos: se contesta con la caja del chat, que no se borra al redibujar.
 */
export function tarjetaEsc(x: Escalacion, cabecera?: string) {
  const id = esc(x.id),
    enChat = !cabecera;
  if (x.tipo === 'permiso')
    return `<article class="ec">${cabecera || ''}<p class="eq">Pide permiso para:</p>${x.items.map(i => `<code class="cmd">${esc(descItem(i))}</code>`).join('')}${x.texto && !enChat ? `<details><summary>Lo que dijo el empleado</summary><div class="md">${md(x.texto)}</div></details>` : ''}${enChat ? '' : `<input id="m-${id}" placeholder="Motivo, si rechazás">`}<div class="bt"><button class="pri ib" data-a="aprobar" data-id="${id}" title="Aprobar y seguir" aria-label="Aprobar y seguir">✓</button>${sirveParaTodas(x) ? `<button data-a="aprobarTodas" data-id="${id}" title="No lo vuelve a pedir en este loop. Vale solo para este comando, tal cual, y lo podés quitar desde el detalle">✓ Para todas las vueltas</button>` : ''}<button class="ib" data-a="rechazar" data-id="${id}" title="Rechazar" aria-label="Rechazar">✕</button></div>${enChat ? '<p class="hint">También está en 🔔. Si le escribís abajo, no lo aprueba: le llega tu mensaje y la tarea sigue.</p>' : ''}</article>`;
  return `<article class="ec">${cabecera || ''}<div class="eq md">${md(x.pregunta)}</div>${x.contexto ? `<div class="ex md">${md(x.contexto)}</div>` : ''}${(x.trail || []).map(r => `<p class="tr"><b>${esc(nomNivel(r.nivel, r.quien))}:</b> ${esc(r.motivo || 'no pudo decidir')}</p>`).join('')}${x.opciones?.length ? `<div class="op">${x.opciones.map((o, i) => `<button data-a="opcion" data-id="${id}" data-i="${i}">${esc(o)}</button>`).join('')}</div>` : ''}${enChat ? '<p class="hint">Respondé abajo: tu mensaje cierra la consulta y la tarea sigue. Las opciones lo completan.</p>' : `<textarea id="r-${id}" rows="3" placeholder="Tu respuesta"></textarea><div class="bt"><button class="pri ib" data-a="responder" data-id="${id}" title="Responder" aria-label="Responder">➤</button></div>`}</article>`;
}

/** Si la lista está al final o casi: después de redibujar, se la vuelve a llevar ahí. */
export const alFinal = (l: HTMLElement) => l.scrollHeight - l.scrollTop - l.clientHeight < 80;

/** La caja de texto de un chat: Tab completa la sugerencia, Enter envía y Shift+Enter salta de línea. */
export function escucharCaja(f: HTMLFormElement, campo: HTMLTextAreaElement, sugerencia: () => string | null | undefined, enviar: (s: string) => void) {
  f.addEventListener('submit', e => {
    e.preventDefault();
    enviar(campo.value);
  });
  campo.addEventListener('keydown', e => {
    if (tabSug(e, campo, sugerencia())) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      f.requestSubmit();
    }
  });
}
