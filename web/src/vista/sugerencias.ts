// Próximo pedido sugerido: se muestra en el campo vacío y Tab lo completa.
import { tarea } from '../dominio/tareas.ts';
import { ui } from './ui.ts';

export function tabSug(e: KeyboardEvent, el: HTMLTextAreaElement, sug?: string | null) {
  if (e.key !== 'Tab' || e.shiftKey || e.ctrlKey || e.altKey || el.value || !sug) return false;
  e.preventDefault();
  el.value = sug;
  el.setSelectionRange(sug.length, sug.length);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}
export const t0Sug = () => {
  const t = ui.sel && tarea(ui.sel);
  return t && t.sesion && t.estado !== 'curso' ? t.sugerencia : null;
};
export const phSug = (sug: string | null | undefined, ph = '') => (sug ? sug + '   ⇥ Tab' : ph);
