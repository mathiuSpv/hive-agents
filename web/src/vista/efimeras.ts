// Ephemeral tasks en pantalla: la tarjeta del tablero y su detalle.
import { md } from '../base/markdown.ts';
import { esc } from '../base/texto.ts';
import { dur, fecha, rel } from '../base/tiempo.ts';
import { COLS } from '../dominio/constantes.ts';
import { colEfi, enMarcha, ESTADO_EFI, tituloEfi } from '../dominio/efimeras.ts';
import { S, vivos } from '../dominio/estado.ts';
import { cat } from '../dominio/eventos.ts';
import { idCorto, proy } from '../dominio/tareas.ts';
import type { Efimera, Entrada } from '../dominio/tipos.ts';
import { ICO, pcol } from './dibujos.ts';
import { $, revBaj } from './dom.ts';
import { ui } from './ui.ts';

const RAYO = `<span class="rayo" role="img" title="Ephemeral task" aria-label="Ephemeral task">${ICO.rayo}</span>`;
const nomProy = (e: Efimera) => (e.proyectoId ? proy(e.proyectoId).nombre : 'Sin proyecto');
const icoDe = (x: Entrada) => ICO[x.k === 'tool' ? cat(x.tool) : x.k] || ICO.other;

export function tarjetaEfi(e: Efimera) {
  const ult = e.estado === 'curso' ? vivos.get(e.id)?.at(-1) : null;
  const bd = e.estado === 'curso' ? ' run' : e.estado === 'interrumpida' ? ' al' : '';
  return `<button class="card${ui.sel === e.id ? ' on' : ''}" style="--pc:${pcol(e.proyectoId)}" data-a="abrir" data-id="${esc(e.id)}"><span class="cp"><span>${esc(nomProy(e))}</span><time>${rel(e.act)}</time>${RAYO}</span><span class="ct">${esc(tituloEfi(e))}</span><span class="cf"><span class="ag">Solo lectura</span><span class="tid" title="ID: ${esc(e.id)}">${esc(idCorto(e))}</span>${e.estado === 'revisar' ? '' : `<span class="bd${bd}">${ESTADO_EFI[e.estado]}</span>`}</span>${e.error ? `<span class="cl mal"><span>${esc(e.error.replace(/\s+/g, ' ').slice(0, 140))}</span></span>` : ''}${ult ? `<span class="cl">${icoDe(ult)}<span>${esc(ult.s.slice(0, 140))}</span></span>` : ''}</button>`;
}
function botones(e: Efimera) {
  const id = `data-id="${esc(e.id)}"`;
  if (e.estado === 'revisar')
    return `<button class="pri" ${id} data-a="efiFinalizar" title="La borra del tablero con su resultado">✓ Finalizar</button>`;
  const seguro = ui.quitarArm === e.id;
  return `${enMarcha(e) ? `<button class="ib" ${id} data-a="efiDetener" title="Detener" aria-label="Detener">⏹</button>` : `<button class="pri" ${id} data-a="efiReintentar">▶ Reintentar</button>`}<button class="ib" ${id} data-a="quitar" title="${seguro ? 'Confirmar: quitar del tablero' : 'Quitar del tablero'}" aria-label="Quitar del tablero">${seguro ? '🗑 ¿Seguro?' : '🗑'}</button>`;
}
function cabecera(e: Efimera) {
  const c = colEfi(e),
    L = COLS.filter(([k]) => k !== 'hecha'),
    i = L.findIndex(([k]) => k === c),
    mal = e.estado === 'interrumpida';
  const tardo = e.durMs == null ? '' : e.durMs < 6e4 ? Math.max(1, Math.round(e.durMs / 1000)) + ' s' : dur(e.durMs);
  return `<div class="dt"><h2 title="${esc(tituloEfi(e, 600))}"><span class="pn" style="--pc:${pcol(e.proyectoId)}">${esc(nomProy(e))}</span> - ${esc(tituloEfi(e))}</h2>${RAYO}<button class="x" data-a="cerrar" aria-label="Cerrar">×</button></div><div class="chips"><span class="chip">Ephemeral task · solo lectura</span><button type="button" class="chip cid" data-a="copiarId" data-id="${esc(e.id)}" title="ID: ${esc(e.id)} (clic para copiar)">${esc(idCorto(e))} ⧉</button><span class="chip">${esc(e.modelo || S.config.mEmp)}</span><span class="chip">Creada ${fecha(e.creada)}</span>${tardo ? `<span class="chip">Tardó ${tardo}</span>` : ''}</div><div class="bt">${botones(e)}</div>
  <div class="steps">${L.map(([, n], j) => `<div class="st${j < i ? ' ok' : ''}${j === i ? ' now' + (mal ? ' al' : '') : ''}">${n}${j === i && mal ? ' · ' + ESTADO_EFI.interrumpida.toLowerCase() : ''}</div>`).join('')}</div>`;
}
/** Los últimos pasos. Solo están en memoria: no se guarda un registro de cada una. */
function pasos(e: Efimera) {
  const L = (vivos.get(e.id) || []).slice(-12);
  return `<div class="pan"><h3>Qué está haciendo</h3>${L.length ? `<ol class="traza">${L.map(x => `<li class="${x.k}"><span>${icoDe(x)}</span><div>${esc(x.s.slice(0, 400))}</div></li>`).join('')}</ol>` : '<p class="hint">Arrancando…</p>'}</div>`;
}
/** Dibuja la ephemeral en el panel de detalle. */
export function pintarEfi(e: Efimera) {
  $('#dw').hidden = $('#veil').hidden = false;
  $('#dwf').hidden = $('#dws').hidden = true;
  $('#dw').classList.remove('res');
  const k = JSON.stringify([e.id, e.estado, e.act, ui.quitarArm, S.proyectos.length, enMarcha(e) && vivos.get(e.id)?.length]);
  if (k === ui.dwKey) return;
  const otra = !ui.dwKey.startsWith(JSON.stringify([e.id]).slice(0, -1));
  ui.dwKey = k;
  ui.abajo = false;
  $('#dwh').innerHTML = cabecera(e);
  $('#dwv').innerHTML = e.error ? `<p class="err">${esc(e.error)}</p>` : '';
  $('#dwt').innerHTML =
    (e.resultado ? `<div class="pan"><h3>Resultado</h3><div class="md">${md(e.resultado)}</div></div>` : enMarcha(e) ? pasos(e) : '') +
    `<div class="pan"><h3>Pedido</h3><div class="md">${md(e.pedido)}</div></div>`;
  if (otra) $('#dwb').scrollTop = 0;
  revBaj();
}
