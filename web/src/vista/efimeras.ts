// Ephemeral tasks en pantalla: la tarjeta del tablero y su detalle.
import { esc } from '../base/texto.ts';
import { dur, fecha } from '../base/tiempo.ts';
import { COLS } from '../dominio/constantes.ts';
import { colEfi, enMarcha, ESTADO_EFI, tituloEfi } from '../dominio/efimeras.ts';
import { S, vivos } from '../dominio/estado.ts';
import { idCorto, proy } from '../dominio/tareas.ts';
import type { Efimera } from '../dominio/tipos.ts';
import { ICO, icoDe } from './dibujos.ts';
import { $, revBaj } from './dom.ts';
import { cuerpoMd } from './conversacion.ts';
import { barra, boton, cabeza, chipId, error, ib, insignia, linea, panel, quitar, tarjeta, ultimo } from './piezas.ts';
import { ui } from './ui.ts';

const RAYO = `<span class="rayo" role="img" title="Ephemeral task" aria-label="Ephemeral task">${ICO.rayo}</span>`;
const nomProy = (e: Efimera) => (e.proyectoId ? proy(e.proyectoId).nombre : 'Sin proyecto');

export const tarjetaEfi = (e: Efimera) =>
  tarjeta({
    ...e,
    proyecto: nomProy(e),
    titulo: tituloEfi(e),
    idc: idCorto(e),
    idTip: 'ID: ' + e.id,
    marca: RAYO,
    pie: '<span class="ag">Solo lectura</span>',
    estado: e.estado === 'revisar' ? '' : insignia(ESTADO_EFI[e.estado], e.estado === 'curso' ? 'run' : e.estado === 'interrumpida' ? 'al' : ''),
    abajo: (e.error ? linea(e.error.replace(/\s+/g, ' '), '', 'mal') : '') + (e.estado === 'curso' ? ultimo(vivos.get(e.id)?.at(-1)) : '')
  });
function botones(e: Efimera) {
  if (e.estado === 'revisar') return boton({ a: 'efiFinalizar', id: e.id, clase: 'pri', tip: 'La borra del tablero con su resultado' }, '✓ Finalizar');
  return (enMarcha(e) ? ib('efiDetener', e.id, 'Detener', '⏹') : boton({ a: 'efiReintentar', id: e.id, clase: 'pri' }, '▶ Reintentar')) + quitar(e.id);
}
function cabecera(e: Efimera) {
  const c = colEfi(e),
    L = COLS.filter(([k]) => k !== 'hecha'),
    i = L.findIndex(([k]) => k === c),
    mal = e.estado === 'interrumpida';
  const tardo = e.durMs == null ? '' : e.durMs < 6e4 ? Math.max(1, Math.round(e.durMs / 1000)) + ' s' : dur(e.durMs);
  return `${cabeza(tituloEfi(e, 600), e.proyectoId, nomProy(e), tituloEfi(e), RAYO)}<div class="chips"><span class="chip">Ephemeral task · solo lectura</span>${chipId(e.id, idCorto(e), 'ID: ' + e.id)}<span class="chip">${esc(e.modelo || S.config.mEmp)}</span><span class="chip">Creada ${fecha(e.creada)}</span>${tardo ? `<span class="chip">Tardó ${tardo}</span>` : ''}</div><div class="bt">${botones(e)}</div>
  ${barra(L.map(l => l[1]), i, L[i]![1] + (mal ? ' · ' + ESTADO_EFI.interrumpida.toLowerCase() : ''), mal)}`;
}
/** Los últimos pasos. Solo están en memoria: no se guarda un registro de cada una. */
function pasos(e: Efimera) {
  const L = (vivos.get(e.id) || []).slice(-12);
  return panel('Qué está haciendo', L.length ? `<ol class="traza">${L.map(x => `<li class="${x.k}"><span>${icoDe(x)}</span><div>${esc(x.s.slice(0, 400))}</div></li>`).join('')}</ol>` : '<p class="hint">Arrancando…</p>');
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
  $('#dwv').innerHTML = error(e.error);
  $('#dwt').innerHTML = (e.resultado ? panel('Resultado', cuerpoMd(e.resultado)) : enMarcha(e) ? pasos(e) : '') + panel('Pedido', cuerpoMd(e.pedido));
  if (otra) $('#dwb').scrollTop = 0;
  revBaj();
}
