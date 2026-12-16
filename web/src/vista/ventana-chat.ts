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
  {
    const fi = d.createElement('link');
    fi.rel = 'icon';
    fi.type = 'image/png';
    fi.href = icono(64);
    d.head.appendChild(fi);
  }
  adoptarVentanaChat('HiveAgents · Chat');
  d.documentElement.setAttribute('data-theme', document.documentElement.getAttribute('data-theme') || '');
  {
    const st = d.createElement('style');
    st.textContent = cssApp;
    d.head.appendChild(st);
  }
  const ex = d.createElement('style');
  ex.textContent = 'html,body{height:100%}body{display:flex}#inbox{flex:1;border-top:0;box-shadow:none}';
  d.head.appendChild(ex);
  escucharTambienEn(d);
  d.body.appendChild(d.adoptNode(document.getElementById('inbox')!));
  $('main').classList.add('sinchat');
  w.addEventListener('pagehide', chatVolver);
  const b = $('#chpop');
  b.title = 'Volver a poner el chat en la ventana principal';
  b.setAttribute('aria-label', b.title);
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
    const b = document.getElementById('chpop')!;
    b.title = 'Abrir el chat en otra ventana';
    b.setAttribute('aria-label', b.title);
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
