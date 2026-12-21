// Botones: el data-a de cada botón es el nombre de una función de A que recibe su data-id.
import { uid } from '../base/texto.ts';
import { efimera } from '../dominio/efimeras.ts';
import { escId } from '../dominio/escalaciones.ts';
import { S } from '../dominio/estado.ts';
import { congelada, encolar, proy, tarea } from '../dominio/tareas.ts';
import { ejecutarPlan } from '../servicios/acciones.ts';
import { detener, quitarTarea } from '../servicios/agentes.ts';
import { abrirRuta, mostrarRuta } from '../servicios/archivos.ts';
import { marcarHecha } from '../servicios/cierre.ts';
import { permiso, responderEsc } from '../servicios/consultas.ts';
import { detenerEfimera, finalizarEfimera, reintentarEfimera } from '../servicios/efimeras.ts';
import { cargarLog, guardar } from '../servicios/guardado.ts';
import { ahoraLoop, cortarLoop, pausarLoop, quitarPermisoLoop, reanudarLoop } from '../servicios/loops.ts';
import { cortarFlujo, pausarFlujo, reanudarFlujo, rehacerDesde, reintentarPaso } from '../servicios/flujos.ts';
import { resolverOk } from '../servicios/orquestador.ts';
import { abrirLogin, loginListo, olvidarSesion } from '../servicios/sesiones.ts';
import { abrirTerminal } from '../servicios/terminal.ts';
import { aplicarTema, buscarEntornos, modalAjustes } from './ajustes.ts';
import { pintarCita } from './chat.ts';
import { cerrarDlg, modalCred, pedirHecha } from './dialogos.ts';
import { $, irFinal, toast } from './dom.ts';
import { ui, ventanaChat, type Filtro, type Solapa } from './ui.ts';
import { chatAparte, chatVolver } from './ventana-chat.ts';

type Accion = (id: string, b: HTMLElement) => unknown;
/** Lo escrito en el motivo de un permiso (m) o en la respuesta de una consulta (r), en la tarjeta del botón: la misma consulta puede estar en 🔔 y en el chat de la tarea. */
const campo = (k: 'm' | 'r', id: string, b: HTMLElement) => (b.closest('.ec') || document).querySelector<HTMLInputElement>(`[id="${k}-${CSS.escape(id)}"]`);
const motivoEn = (id: string, b: HTMLElement) => campo('m', id, b)?.value.trim();
const permisoDe = (id: string) => {
  const x = escId(id);
  return x?.tipo === 'permiso' ? x : undefined;
};
const resolver = (id: string, aprobar: boolean) => {
  const mal = resolverOk(
    (S.okOrq || []).find(x => x.id === id),
    aprobar
  );
  if (mal) toast(mal);
};
const avisarSi = (mal: string) => {
  if (mal) toast(mal);
};
export const A = {
  okSi: id => {
    resolver(id, true);
  },
  okNo: id => {
    resolver(id, false);
  },
  citar: id => {
    const m = (S.orqHist || []).find(x => x.id === id);
    if (!m) return;
    const sel = ui.seleccion && ui.seleccion.id === id ? ui.seleccion.txt : '';
    ui.cita = { id, txt: (sel || String(m.texto || '')).replace(/\s+/g, ' ').trim().slice(0, 600), esc: m.esc || null };
    ui.seleccion = null;
    pintarCita();
    setTimeout(() => $('#chm').focus(), 0);
  },
  sinCita: () => {
    ui.cita = null;
    pintarCita();
  },
  sacarCola: id => {
    S.orqHist = (S.orqHist || []).filter(m => !(m.id === id && m.cola));
  },
  oqVer: () => {
    ui.verOrq = !ui.verOrq;
  },
  verTraza: id => {
    ui.trazas.has(id) ? ui.trazas.delete(id) : ui.trazas.add(id);
  },
  loginListo: id =>
    loginListo(
      (S.logins || []).find(l => l.id === id),
      'me avisaste'
    ),
  loginAbrir: id => {
    const L = (S.logins || []).find(l => l.id === id);
    if (L && L.estado === 'abierta') abrirLogin(L);
  },
  resumen: () => {
    ui.resumen = !ui.resumen;
    ui.dwKey = '';
  },
  tabR: id => {
    ui.solapa = id as Solapa;
  },
  notif: () => {
    ui.notif = !ui.notif;
    ui.sel = null;
    ui.inKey = '';
  },
  abrir: id => {
    if (ui.sel !== id) {
      ui.filtro = 'todo';
      ui.limite = 250;
      ui.abajo = true;
      ui.solapa = tarea(id)?.loop ? 'loop' : tarea(id)?.flujo ? 'det' : 'arch';
    }
    ui.sel = id;
    ui.notif = false;
    ui.quitarArm = null;
    ui.dwKey = '';
    const t = tarea(id);
    if (t) cargarLog(t);
    else if (efimera(id)) ui.resumen = false;
    setTimeout(() => {
      const m = $('#msg');
      if (ui.sel === id && !m.disabled) m.focus();
    }, 0);
  },
  cerrar: () => {
    ui.resumen = false;
    ui.sel = null;
    ui.notif = false;
    ui.inKey = '';
  },
  oqEjecutar: async id => {
    const m = (S.orqHist || []).find(x => x.id === id);
    if (m?.estado === 'propuesta') await ejecutarPlan(m, true);
  },
  chatAparte: () => {
    if (ventanaChat()) chatVolver();
    else chatAparte();
  },
  hechaIgual: () => {
    const t = tarea(ui.cerrando);
    cerrarDlg();
    if (t) marcarHecha(t);
  },
  credencial: id => {
    const t = tarea(id);
    if (t) modalCred(t);
  },
  tema: id => {
    S.config.tema = id as typeof S.config.tema;
    aplicarTema();
    guardar();
    document.querySelectorAll<HTMLElement>('#dlg .tema').forEach(b => {
      b.classList.toggle('on', b.dataset.id === id);
      b.setAttribute('aria-checked', String(b.dataset.id === id));
    });
  },
  irFinal: id => irFinal(id),
  ajTab: id => {
    const d = $('#dlg');
    d.querySelectorAll<HTMLElement>('.ajt').forEach(b => b.classList.toggle('on', b.dataset.id === id));
    d.querySelectorAll<HTMLElement>('.ajs').forEach(x => x.classList.toggle('on', x.dataset.s === id));
  },
  copiarId: id => {
    navigator.clipboard.writeText(id).then(
      () => toast('UUID copiado: ' + id),
      () => toast('No pude copiarlo: ' + id)
    );
  },
  abrirArch: id => {
    abrirRuta(id).catch(e => toast('No pude abrirlo: ' + e.message));
  },
  okTodo: () => {
    const O = (S.okOrq || []).filter(o => o.estado === 'abierta'),
      P = (S.orqHist || []).filter(m => m.estado === 'propuesta');
    O.forEach(o => (o.estado = 'descartada'));
    P.forEach(m => (m.estado = 'descartada'));
    if (O.length) (S.orqHist ||= []).push({ id: uid(), rol: 'vos', texto: 'Descarté sin ejecutar: ' + O.map(o => o.que).join('; '), t: Date.now() });
  },
  oqDescartar: id => {
    const m = (S.orqHist || []).find(x => x.id === id);
    if (m?.estado === 'propuesta') m.estado = 'descartada';
  },
  fp: id => {
    ui.proyecto = id || null;
  },
  filtro: id => {
    ui.filtro = id as Filtro;
    ui.limite = 250;
  },
  mas: () => {
    ui.limite += 250;
  },
  copiar: id =>
    navigator.clipboard.writeText(tarea(id)?.sesion || '').then(
      () => toast('Id de sesión copiado.'),
      () => toast('No pude copiar.')
    ),
  carpeta: id => {
    const t = tarea(id);
    if (t) abrirRuta(t.worktree || proy(t.proyectoId).path).catch(e => toast(e.message));
  },
  terminal: async id => {
    const t = tarea(id),
      mal = t && (await abrirTerminal(t));
    if (mal) toast(mal);
  },
  mostrar: f => mostrarRuta(f).catch(e => toast(e.message)),
  ajustes: modalAjustes,
  entornos: buscarEntornos,
  cerrarDlg,
  opcion: (id, b) => {
    const x = escId(id);
    // En el chat de la tarea la tarjeta no tiene campo: se contesta con la caja del chat.
    const el = campo('r', id, b) || (b.closest('#dw') ? $('#msg') : null);
    if (el?.disabled) return toast('Ahora no se le puede escribir: mirá el motivo en la caja de texto.');
    if (x?.tipo === 'consulta' && el) {
      el.value = x.opciones[Number(b.dataset.i)] || '';
      el.focus();
    }
  },
  iniciar: id => encolar(tarea(id)),
  sacar: id => {
    const t = tarea(id);
    if (t) t.estado = t.sesion ? 'interrumpida' : 'nueva';
  },
  detener: id => {
    detener(tarea(id));
  },
  reanudar: id => encolar(tarea(id)),
  reanudarTodas: () => S.tareas.filter(t => t.estado === 'interrumpida' && !congelada(t)).forEach(t => encolar(t)),
  hecha: id => {
    const t = tarea(id);
    if (t) pedirHecha(t);
  },
  reabrir: id => {
    const t = tarea(id);
    // Si nunca llegó a arrancar no hay nada que revisar: se puede iniciar.
    if (t) t.estado = t.sesion || t.flujo ? 'revisar' : 'nueva';
  },
  olvidarCuenta: id => {
    olvidarSesion(id);
    toast('Sesión olvidada.');
    cerrarDlg();
  },
  quitar: id => {
    if (ui.quitarArm !== id) {
      ui.quitarArm = id;
      return;
    }
    const e = efimera(id);
    if (e) finalizarEfimera(e);
    else quitarTarea(id);
    ui.sel = null;
    ui.quitarArm = null;
  },
  efiDetener: id => {
    const e = efimera(id);
    if (e) detenerEfimera(e);
  },
  efiReintentar: id => {
    const e = efimera(id);
    if (e) reintentarEfimera(e);
  },
  efiFinalizar: id => {
    const e = efimera(id);
    if (e) finalizarEfimera(e);
    ui.sel = null;
  },
  aprobar: (id, b) => permiso(permisoDe(id), true, motivoEn(id, b)),
  aprobarTodas: id => permiso(permisoDe(id), true, '', 'vos', true),
  loopPausar: id => avisarSi(pausarLoop(tarea(id))),
  loopReanudar: id => avisarSi(reanudarLoop(tarea(id))),
  loopAhora: id => avisarSi(ahoraLoop(tarea(id))),
  loopCortar: id => {
    if (ui.quitarArm !== 'loop:' + id) {
      ui.quitarArm = 'loop:' + id;
      return;
    }
    ui.quitarArm = null;
    avisarSi(cortarLoop(tarea(id)));
  },
  flujoPausar: id => avisarSi(pausarFlujo(tarea(id))),
  flujoReanudar: id => avisarSi(reanudarFlujo(tarea(id))),
  flujoCortar: id => {
    if (ui.quitarArm !== 'flujo:' + id) {
      ui.quitarArm = 'flujo:' + id;
      return;
    }
    ui.quitarArm = null;
    avisarSi(cortarFlujo(tarea(id)));
  },
  pasoReintentar: (id, b) => avisarSi(reintentarPaso(tarea(id), b.dataset.p)),
  pasoDesde: (id, b) => {
    const k = `desde:${id}:${b.dataset.p}`;
    if (ui.quitarArm !== k) {
      ui.quitarArm = k;
      return;
    }
    ui.quitarArm = null;
    avisarSi(rehacerDesde(tarea(id), b.dataset.p));
  },
  loopQuitarPermiso: (id, b) => quitarPermisoLoop(tarea(id), Number(b.dataset.i)),
  rechazar: (id, b) => permiso(permisoDe(id), false, motivoEn(id, b)),
  responder: (id, b) => {
    const x = escId(id);
    const s = campo('r', id, b)?.value.trim();
    if (!s) return toast('Escribí la respuesta.');
    if (x?.tipo === 'consulta') responderEsc(x, s, 'la persona');
  },
  reintentar: () => location.reload()
} satisfies Record<string, Accion>;
export type Boton = keyof typeof A;
/** Los que no cambian el estado: después de ellos no se guarda ni se planifica. */
export const LIBRES = new Set<Boton>([
  'irFinal',
  'tema',
  'ajTab',
  'entornos',
  'terminal',
  'chatAparte',
  'abrirArch',
  'abrir',
  'cerrar',
  'ajustes',
  'cerrarDlg',
  'opcion',
  'filtro',
  'mas',
  'copiar',
  'fp',
  'notif',
  'citar',
  'sinCita',
  'sacarCola',
  'resumen',
  'tabR',
  'oqVer',
  'verTraza'
]);
