// Piezas que se repiten en toda la pantalla: botones, paneles y filas de botones.
import { esc } from '../base/texto.ts';
import { rel } from '../base/tiempo.ts';
import type { Entrada } from '../dominio/tipos.ts';
import { icoDe, pcol } from './dibujos.ts';
import { ui } from './ui.ts';

/**
 * Un botón. a: la función de A (acciones.ts) que corre al hacer clic; tests/arquitectura comprueba que exista. id, tip (globo de
 * ayuda) y aria (nombre para lectores; true: el mismo que tip) son texto: boton() los escapa. clase (fijas del código), attrs
 * (data-i="2") y html (el contenido) van tal cual: tienen que venir ya escapados. suelto: no envía su formulario.
 */
export interface Btn { a: string; id?: string; tip?: string; aria?: string | true; clase?: string; suelto?: boolean; attrs?: string }
export function boton(b: Btn, html: string) {
  const aria = b.aria === true ? b.tip : b.aria;
  return `<button${b.suelto ? ' type="button"' : ''}${b.clase ? ` class="${b.clase}"` : ''} data-a="${b.a}"${b.id != null ? ` data-id="${esc(b.id)}"` : ''}${b.tip ? ` title="${esc(b.tip)}"` : ''}${aria ? ` aria-label="${esc(aria)}"` : ''}${b.attrs ? ' ' + b.attrs : ''}>${html}</button>`;
}
/** Un botón de ícono: el globo de ayuda también es su nombre. */
export const ib = (a: string, id: string | undefined, tip: string, ico: string, clase = '') => boton({ a, id, tip, aria: true, clase: 'ib' + (clase && ' ' + clase) }, ico);
/**
 * Un botón que pide un segundo clic: el primero lo arma (ui.quitarArm = clave) y cambia su texto por "¿Seguro?". La acción
 * tiene que usar armado() con la misma clave.
 */
export const seguro = (b: Btn & { clave: string }, html: string, confirmar: string) => boton(b, ui.quitarArm === b.clave ? confirmar : html);
/** Quitar del tablero una tarea o una ephemeral. */
export const quitar = (id: string) =>
  seguro({ a: 'quitar', id, clave: id, tip: ui.quitarArm === id ? 'Confirmar: quitar del tablero' : 'Quitar del tablero', aria: 'Quitar del tablero', clase: 'ib' }, '🗑', '🗑 ¿Seguro?');
/** Un estado en una pastilla. run: trabajando, con un punto que late; al: espera a la persona o falló. */
export const insignia = (txt: string, k?: 'run' | 'al' | '') => `<span class="bd${k ? ' ' + k : ''}">${esc(txt)}</span>`;
/**
 * Una tarjeta del tablero, de una tarea o de una ephemeral. Texto: proyecto, titulo, idc (el id corto) e idTip. HTML ya
 * escapado: marca (al lado de la hora), pie (antes del id), estado y abajo (las líneas de debajo).
 */
interface Tarjeta { id: string; proyectoId: string; proyecto: string; act: number; titulo: string; idc: string; idTip: string; marca?: string; pie: string; estado: string; abajo: string }
export const tarjeta = (c: Tarjeta) =>
  boton(
    { a: 'abrir', id: c.id, clase: 'card' + (ui.sel === c.id ? ' on' : ''), attrs: `style="--pc:${pcol(c.proyectoId)}"` },
    `<span class="cp"><span>${esc(c.proyecto)}</span><time>${rel(c.act)}</time>${c.marca || ''}</span><span class="ct">${esc(c.titulo)}</span><span class="cf">${c.pie}<span class="tid" title="${esc(c.idTip)}">${esc(c.idc)}</span>${c.estado}</span>${c.abajo}`
  );
/** Una línea de la tarjeta, en monoespaciada: lo último que hizo (con su ícono) o un error. */
export const linea = (s: string, ico = '', clase = '') => `<span class="cl${clase && ' ' + clase}">${ico}<span>${esc(s.slice(0, 140))}</span></span>`;
export const ultimo = (x?: Entrada | null) => (x ? linea(x.s, icoDe(x)) : '');
/** La cabecera de un detalle: "proyecto - título", lo que va al lado (marca, HTML) y la × para cerrarlo. tip, proyecto y titulo son texto. */
export const cabeza = (tip: string, pid: string, proyecto: string, titulo: string, marca = '') =>
  `<div class="dt"><h2 title="${esc(tip)}"><span class="pn" style="--pc:${pcol(pid)}">${esc(proyecto)}</span> - ${esc(titulo)}</h2>${marca}${boton({ a: 'cerrar', clase: 'x', aria: 'Cerrar' }, '×')}</div>`;
/** Los estados de una tarea en fila: los anteriores al actual (i) tildados; el actual, con su texto (HTML) y en rojo si al. */
export const barra = (nombres: string[], i: number, ahora: string, al: boolean) =>
  `<div class="steps">${nombres.map((n, j) => `<div class="st${j < i ? ' ok' : ''}${j === i ? ' now' + (al ? ' al' : '') : ''}">${j === i ? ahora : n}</div>`).join('')}</div>`;
/** Un chip que copia id al hacer clic. txt y tip son texto. */
export const chipId = (id: string, txt: string, tip: string) => boton({ a: 'copiarId', id, suelto: true, clase: 'chip cid', tip: tip + ' (clic para copiar)' }, esc(txt) + ' ⧉');
/** Un panel con su título. titulo y html son HTML ya escapado. */
export const panel = (titulo: string, html: string) => `<div class="pan"><h3>${titulo}</h3>${html}</div>`;
/** Pares de nombre y valor, ya escapados; el tercero es la clase del valor (mono). */
export const datos = (L: (readonly [string, string | number, string?] | false | '' | 0 | null | undefined)[]) =>
  `<dl>${L.map(d => (d ? `<dt>${d[0]}</dt><dd${d[2] ? ` class="${d[2]}"` : ''}>${d[1]}</dd>` : '')).join('')}</dl>`;
export const error = (s?: string | null) => (s ? `<p class="err">${esc(s)}</p>` : '');
/** Una fila de botones; vacía si no hay ninguno. */
export const fila = (L: string[], clase = '') => (L.length ? `<div class="bt${clase && ' ' + clase}">${L.join('')}</div>` : '');
