// Globos de ayuda: reemplazan al title del navegador.
import { onDoc } from './dom.ts';

export function escucharGlobos() {
  let tip: HTMLElement | null = null,
    tEl: HTMLElement | null = null,
    tT: ReturnType<typeof setTimeout> | undefined;
  const quitar = () => {
    clearTimeout(tT);
    tEl = null;
    if (tip) {
      tip.classList.remove('on');
      tip.remove();
    }
  };
  const texto = (el: HTMLElement) => {
    if (el.hasAttribute('title')) {
      const v = el.getAttribute('title');
      el.removeAttribute('title');
      if (v) el.dataset.tip = v;
      else delete el.dataset.tip;
    }
    return el.dataset.tip || '';
  };
  const mostrar = (el: HTMLElement) => {
    const v = texto(el);
    if (!v || !el.isConnected) return;
    tip = tip || Object.assign(document.createElement('div'), { id: 'tip', role: 'tooltip' });
    tip.textContent = v;
    (el.closest('dialog[open]') || el.ownerDocument.body).appendChild(tip);
    const r = el.getBoundingClientRect(),
      w = tip.offsetWidth,
      h = tip.offsetHeight,
      m = 8,
      arriba = r.top - h - m > 4;
    const x = Math.min(el.ownerDocument.defaultView!.innerWidth - w - 4, Math.max(4, r.left + r.width / 2 - w / 2));
    tip.style.left = x + 'px';
    tip.style.top = (arriba ? r.top - h - m : r.bottom + m) + 'px';
    tip.dataset.lado = arriba ? 'arriba' : 'abajo';
    tip.style.setProperty('--ax', Math.min(w - 10, Math.max(10, r.left + r.width / 2 - x)) + 'px');
    requestAnimationFrame(() => tip?.classList.add('on'));
  };
  const sobre = (e: Event & { target: HTMLElement }) => {
    const el = e.target.closest?.<HTMLElement>('[title],[data-tip]') || null;
    if (el === tEl) return;
    quitar();
    if (!el) return;
    texto(el);
    if (!el.dataset.tip) return;
    tEl = el;
    tT = setTimeout(
      () => {
        if (tEl === el) mostrar(el);
      },
      e.type === 'focusin' ? 0 : 350
    );
  };
  onDoc('mouseover', sobre);
  onDoc('focusin', e => {
    if (e.target.matches?.(':focus-visible')) sobre(e);
  });
  onDoc('mouseout', e => {
    if (tEl && !tEl.contains(e.relatedTarget as Node | null)) quitar();
  });
  for (const ev of ['focusout', 'pointerdown', 'keydown', 'wheel'] as const) onDoc(ev, quitar, true);
  addEventListener('blur', quitar);
  addEventListener('resize', quitar);
}
