// Archivos soltados o pegados en un campo de texto: agrega su ruta.
import { rutasDe } from '../servicios/archivos.ts';
import { onDoc } from './dom.ts';

const CAMPO_TXT = 'textarea,input:not([type]),input[type=text],input[type=search]';
type Campo = HTMLTextAreaElement | HTMLInputElement;
let campoDrop: Campo | null = null;
function insertarRutas(el: Campo, R: string[]) {
  const v = el.value,
    a = el.selectionStart ?? v.length,
    b = el.selectionEnd ?? a;
  const t = (a && !/\s$/.test(v.slice(0, a)) ? ' ' : '') + R.map(r => (/\s/.test(r) ? `"${r}"` : r)).join(' ') + ' ';
  el.focus();
  el.setRangeText(t, a, b, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
async function adjuntar(el: Campo, F: FileList) {
  const R = await rutasDe([...F]);
  if (R.length) insertarRutas(el, R);
}
const campoAdj = (e: { target: HTMLElement }) => {
  const c = e.target?.closest?.<Campo>(CAMPO_TXT);
  return c && !c.disabled && !c.readOnly ? c : null;
};
function marcaDrop(c: Campo | null) {
  if (campoDrop === c) return;
  campoDrop?.classList.remove('adjdrop');
  campoDrop = c;
  c?.classList.add('adjdrop');
}
const conArchivos = (e: DragEvent) => [...(e.dataTransfer?.types || [])].includes('Files');
export function escucharAdjuntos() {
  onDoc('dragover', e => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    const c = campoAdj(e);
    e.dataTransfer!.dropEffect = c ? 'copy' : 'none';
    marcaDrop(c);
  });
  onDoc('dragleave', e => {
    if (!e.relatedTarget) marcaDrop(null);
  });
  onDoc('drop', e => {
    if (!conArchivos(e)) return;
    e.preventDefault();
    marcaDrop(null);
    const c = campoAdj(e);
    if (c) adjuntar(c, e.dataTransfer!.files);
  });
  onDoc('paste', e => {
    const c = campoAdj(e),
      cd = e.clipboardData;
    if (!c || !cd?.files?.length || cd.getData('text/plain')) return;
    e.preventDefault();
    adjuntar(c, cd.files);
  });
}
