// Clics, teclado y formularios de la ventana.
import { decisionDeEsc } from '../dominio/decisiones.ts';
import { enMarcha } from '../dominio/efimeras.ts';
import { cerrarEsc, escDe } from '../dominio/escalaciones.ts';
import { flujoVivo } from '../dominio/flujo.ts';
import { loopVivo } from '../dominio/loop.ts';
import { enLinux } from '../base/sistema.ts';
import { S, procs } from '../dominio/estado.ts';
import { escribirle, sinMensajes, tarea } from '../dominio/tareas.ts';
import { alIrse, guardar, sinGuardar } from '../servicios/guardado.ts';
import { cortarOrq, orq } from '../servicios/orquestador.ts';
import { planificar } from '../servicios/planificador.ts';
import { A, LIBRES, type Boton } from './acciones.ts';
import { guardarAjustes } from './ajustes.ts';
import { pedirCierre, reintentarHecha } from './dialogos.ts';
import { $, irFinal, onDoc, revBaj } from './dom.ts';
import { render } from './pintar.ts';
import { t0Sug, tabSug } from './sugerencias.ts';
import { ui, ventanaChat } from './ui.ts';

export function escucharDivisor() {
  const sp = $('#split');
  sp.addEventListener('pointerdown', e => {
    e.preventDefault();
    sp.setPointerCapture(e.pointerId);
    sp.classList.add('drag');
    const r = $('main').getBoundingClientRect();
    const mv = (ev: PointerEvent) => {
      const fr = Math.min(0.85, Math.max(0.12, (r.bottom - ev.clientY) / r.height));
      document.documentElement.style.setProperty('--ch', (fr * 100).toFixed(1) + '%');
      S.config.chatFr = fr;
    };
    const up = () => {
      sp.classList.remove('drag');
      sp.removeEventListener('pointermove', mv);
      sp.removeEventListener('pointerup', up);
      guardar();
    };
    sp.addEventListener('pointermove', mv);
    sp.addEventListener('pointerup', up);
  });
  sp.addEventListener('dblclick', () => {
    delete S.config.chatFr;
    document.documentElement.style.removeProperty('--ch');
    guardar();
  });
}
let saliendo = false;
/** Después de elegir Salir ya no hay que preguntar. */
export const noPreguntar = () => void (saliendo = true);
/** En Linux, cerrar la ventana cierra la app: corta a los agentes, a los loops aunque estén entre vueltas, a los workflows y lo que se estaba guardando. El navegador pregunta con su propio texto. */
export function preguntarAlCerrar(e: BeforeUnloadEvent) {
  const algo = procs.size || orq.ocupado || S.efimeras?.some(enMarcha) || S.tareas.some(t => (loopVivo(t) || flujoVivo(t))?.estado === 'activo') || sinGuardar();
  if (enLinux() && algo && !saliendo) e.preventDefault();
}
export function escucharEventos() {
  addEventListener('beforeunload', preguntarAlCerrar);
  addEventListener('pagehide', () => {
    if (enLinux()) alIrse();
  });
  onDoc('keydown', e => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      ventanaChat()?.focus();
      $('#chm').focus();
    }
  });
  onDoc(
    'toggle',
    e => {
      const k = e.target?.dataset?.k;
      if (k) {
        if ((e.target as HTMLDetailsElement).open) ui.abiertos.add(k);
        else ui.abiertos.delete(k);
      }
    },
    true
  );
  onDoc(
    'scroll',
    e => {
      const id = e.target?.id;
      if (id === 'chl' || id === 'dwb') revBaj();
    },
    true
  );
  onDoc('keydown', e => {
    if ($('#dlg').open) return;
    const enCampo = e.target.closest?.('input,textarea,select,[contenteditable]');
    if ((e.altKey && !e.ctrlKey && e.key === 'ArrowDown') || (!enCampo && e.ctrlKey && e.key === 'End')) {
      e.preventDefault();
      irFinal(ui.sel && !e.target.closest?.('#inbox') ? 'dwb' : 'chl');
    }
  });
  onDoc('click', async e => {
    const b = e.target.closest<HTMLElement>('[data-a]');
    if (!b) return;
    const a = b.dataset.a as Boton,
      id = b.dataset.id || '';
    if (!['quitar', 'loopCortar', 'flujoCortar', 'pasoDesde'].includes(a)) ui.quitarArm = null;
    await (A[a] as ((id: string, b: HTMLElement) => unknown) | undefined)?.(id, b);
    if (!LIBRES.has(a)) {
      guardar();
      planificar();
    }
    render();
  });
  onDoc('keydown', e => {
    if (e.key === 'Escape' && !$('#dlg').open && ui.resumen && ui.sel) {
      e.preventDefault();
      ui.resumen = false;
      ui.dwKey = '';
      render();
      return;
    }
    if (e.key === 'Escape' && !$('#dlg').open && orq.ocupado && !ui.sel && !ui.notif) {
      e.preventDefault();
      cortarOrq();
      return;
    }
    if (e.key === 'Escape' && !$('#dlg').open && (ui.sel || ui.notif)) {
      ui.sel = null;
      ui.notif = false;
      render();
    }
  });
  $('#dlgf').addEventListener('submit', e => {
    e.preventDefault();
    if ($('#dlg').dataset.k === 'hecha') pedirCierre();
    else if ($('#dlg').dataset.k === 'hechaSinGit') reintentarHecha();
    else if ($('#dlg').dataset.k === 'ajustes') guardarAjustes();
  });
  $('#dwf').addEventListener('submit', e => {
    e.preventDefault();
    const t = tarea(ui.sel);
    const s = $('#msg').value.trim();
    if (!t || !s || sinMensajes(t)) return;
    const x = escDe(t.id);
    if (x) {
      cerrarEsc(x, s, 'vos');
      decisionDeEsc(x, s);
    }
    t.sugerencia = null;
    t.comite = null;
    escribirle(t, s);
    $('#msg').value = '';
    guardar();
    render();
    planificar();
  });
  $('#msg').addEventListener('keydown', e => {
    if (tabSug(e, $('#msg'), t0Sug())) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      $('#dwf').requestSubmit();
    }
  });
}
