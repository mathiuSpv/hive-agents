// Chat en una ventana aparte: mueve el panel de una ventana a la otra.
import { icono } from '../base/icono.ts';
import { S } from '../dominio/estado.ts';
import { adoptarVentanaChat } from '../servicios/bandeja.ts';
import { guardar } from '../servicios/guardado.ts';
import { $, escucharTambienEn, toast } from './dom.ts';
import { render } from './pintar.ts';
import { ui, ventanaChat } from './ui.ts';

/** Los estilos de la app: se copian a la ventana nueva porque un <link> recién agregado tarda en aplicarse. */
let cssApp = '';
/** El globo de ayuda y el nombre del botón ⧉. */
const rotular = (b: HTMLElement, s: string) => {
  b.title = s;
  b.setAttribute('aria-label', s);
};
export function chatAparte(auto = false) {
  if (ventanaChat()) {
    ventanaChat()!.focus();
    return;
  }
  const w = window.open('', 'gestos-chat', 'width=560,height=820');
  if (!w) {
    if (!auto) toast('No pude abrir otra ventana.');
    S.config.chatAparte = false;
    guardar();
    return;
  }
  ui.chatWin = w;
  const d = w.document;
  d.open();
  d.write('<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>HiveAgents · Chat</title></head><body></body></html>');
  d.close();
  d.head.append(Object.assign(d.createElement('link'), { rel: 'icon', type: 'image/png', href: icono(64) }));
  adoptarVentanaChat('HiveAgents · Chat');
  d.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || '');
  d.head.append(Object.assign(d.createElement('style'), { textContent: cssApp + 'html,body{height:100%}body{display:flex}#inbox{flex:1;border-top:0;box-shadow:none}' }));
  escucharTambienEn(d);
  d.body.appendChild(d.adoptNode(document.getElementById('inbox')!));
  $('main').classList.add('sinchat');
  w.addEventListener('pagehide', chatVolver);
  rotular($('#chpop'), 'Volver a poner el chat en la ventana principal');
  S.config.chatAparte = true;
  guardar();
  ui.chKey = '';
  render();
  setTimeout(() => $('#chl') && ($('#chl').scrollTop = 1e9), 50);
}
export function chatVolver() {
  const w = ui.chatWin;
  if (!w) return;
  ui.chatWin = null;
  const ib = w.document.getElementById('inbox');
  if (ib) {
    $('main').appendChild(document.adoptNode(ib));
    rotular(document.getElementById('chpop')!, 'Abrir el chat en otra ventana');
  }
  $('main').classList.remove('sinchat');
  if (!w.closed)
    try {
      w.close();
    } catch {}
  S.config.chatAparte = false;
  guardar();
  ui.chKey = '';
  render();
}
export function cargarCss() {
  fetch('/app.css')
    .then(r => r.text())
    .then(t => {
      cssApp = t;
    });
}
