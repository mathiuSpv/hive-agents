// Acceso al DOM. El chat puede estar en otra ventana: $ y onDoc miran las dos.
import { ui, ventanaChat } from './ui.ts';

interface PorId {
  '#chm': HTMLTextAreaElement;
  '#msg': HTMLTextAreaElement;
  '#chf': HTMLFormElement;
  '#dwf': HTMLFormElement;
  '#dlg': HTMLDialogElement;
  '#send': HTMLButtonElement;
  '#logo': HTMLImageElement;
}
type De<K extends string> = K extends keyof PorId ? PorId[K] : K extends `#a-${string}` ? HTMLInputElement : HTMLElement;
/** Los elementos fijos de index.html. No comprueba que exista: los demás se buscan con getElementById. */
export const $ = <K extends string>(s: K) => (document.querySelector(s) || ventanaChat()?.document.querySelector(s)) as De<K>;

type Oyente = [tipo: string, f: (e: any) => void, captura?: boolean];
const oyentes: Oyente[] = [];
/** Como document.addEventListener, también para la ventana del chat cuando se abra. */
export function onDoc<K extends keyof DocumentEventMap>(t: K, f: (e: DocumentEventMap[K] & { target: HTMLElement }) => void, c?: boolean) {
  const o: Oyente = [t, f, c];
  oyentes.push(o);
  document.addEventListener(...o);
}
export function escucharTambienEn(d: Document) {
  for (const o of oyentes) d.addEventListener(...o);
}
let tt: ReturnType<typeof setTimeout> | undefined;
export function toast(s: string) {
  const el = $('#toast');
  el.textContent = s;
  el.hidden = false;
  clearTimeout(tt);
  tt = setTimeout(() => (el.hidden = true), 4500);
}
export function irFinal(id: string) {
  const el = document.getElementById(id) || ui.chatWin?.document?.getElementById(id);
  if (!el) return;
  el.scrollTop = el.scrollHeight;
  if (id === 'dwb') ui.abajo = true;
  revBaj();
}
/** Muestra los botones de ir al final solo si no se está al final. */
export function revBaj() {
  for (const [l, b] of [
    ['chl', 'chbaj'],
    ['dwb', 'dwbaj']
  ] as const) {
    for (const d of [document, ventanaChat()?.document]) {
      const el = d?.getElementById(l),
        bt = d?.getElementById(b);
      if (el && bt) bt.hidden = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    }
  }
}
