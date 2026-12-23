// Puente de HiveAgents del lado de la página: window.claude.use('desktop') sobre las llamadas a Go.
// gx_call manda una llamada; Go contesta con __gx.done y avisa con __gx.ev (procesos), __gx.tray (menú de la bandeja), __gx.abrirTarea (clic en una notificación) y __gx.salir (la persona eligió Salir).
// Se compila aparte y se carga antes que la página. gx_call la pone WebView2 en Windows y enlace.ts en Linux.
import type { Escritorio, Metodos, OpcionesExec, Proceso } from './puente/contrato.ts';

declare global {
  interface Window {
    gx_call(id: number, metodo: string, args: string): Promise<void>;
    __gx: {
      done(id: number, ok: boolean, v: unknown): void;
      ev(id: string, tipo: Salida, d: unknown): void;
      tray(i: number): void;
      abrirTarea(id: string): void;
      salir(): void;
    };
  }
}
type Salida = 'stdout' | 'stderr' | 'error' | 'exit' | 'close';
type Oyentes = Partial<Record<Salida, ((...a: any[]) => void)[]>>;

const pend = new Map<number, { res(v: any): void; rej(e: Error): void }>();
const procesos: Record<string, Oyentes> = {};
const trayClicks: (((e: object) => void) | undefined)[] = [];
let antesDeSalir: () => Promise<unknown> = async () => {};
let alTocar: (id: string) => void = () => {};
// Arranca en la hora: después de recargar puede llegar una respuesta que había pedido la página anterior, y no tiene que coincidir.
let n = Date.now();

function call<M extends keyof Metodos>(m: M, ...a: Metodos[M][0]): Promise<Metodos[M][1]> {
  return new Promise((res, rej) => {
    const id = ++n;
    pend.set(id, { res, rej });
    window.gx_call(id, m, JSON.stringify(a)).catch((e: unknown) => {
      pend.delete(id);
      rej(e instanceof Error ? e : new Error(String(e)));
    });
  });
}
const fire = (L: Oyentes, t: Salida, args: unknown[]) =>
  (L[t] || []).forEach(f => {
    try {
      f(...args);
    } catch (e) {
      console.error(e);
    }
  });

window.__gx = {
  done(id, ok, v) {
    const p = pend.get(id);
    if (!p) return;
    pend.delete(id);
    if (ok) p.res(v);
    else p.rej(new Error(v as string));
  },
  ev(id, t, d) {
    const L = procesos[id];
    if (!L) return;
    if (t === 'error') fire(L, t, [new Error(d as string)]);
    else if (t === 'exit' || t === 'close') fire(L, t, d as unknown[]);
    else fire(L, t, [d]);
    if (t === 'close') delete procesos[id];
  },
  tray(i) {
    trayClicks[i]?.({});
  },
  abrirTarea(id) {
    alTocar(id);
  },
  salir() {
    antesDeSalir()
      .catch(() => {})
      .then(() => call('salir'));
  }
};

function spawn(cmd: string, args: string[] = [], o: OpcionesExec = {}): Proceso {
  const id = 'p' + ++n,
    L: Oyentes = {};
  procesos[id] = L;
  const on = (t: Salida, f: (...a: any[]) => void) => {
    (L[t] ||= []).push(f);
  };
  const st = call('spawn', id, cmd, args, o).catch(e => {
    fire(L, 'error', [e]);
    fire(L, 'close', [-1, null]);
    delete procesos[id];
    throw e;
  });
  st.catch(() => {});
  return {
    pid: st.then(
      r => r?.pid ?? null,
      () => null
    ),
    stdout: { on: (_, f) => on('stdout', f) },
    stderr: { on: (_, f) => on('stderr', f) },
    stdin: { write: d => st.then(() => call('stdin', id, d, false)), end: () => st.then(() => call('stdin', id, '', true)) },
    on: (e: Salida, f: (...a: any[]) => void) => on(e, f),
    kill: () => st.then(() => call('kill', id)),
    soltar: () => st.then(() => call('soltar', id)),
    arbol: () => st.then(() => call('arbol', id))
  };
}

const D: Escritorio = Object.freeze({
  window: { show: () => call('show') },
  app: { dock: { setIcon: u => call('setIcon', u) }, ventanaChat: t => call('ventanaChat', t), alSalir: f => void (antesDeSalir = f) },
  fs: {
    readFile: (p, e) => call('readFile', p, e || 'utf8'),
    writeFile: (p, d, e) => call('writeFile', p, d, e || 'utf8'),
    appendFile: (p, d, e) => call('appendFile', p, d, e || 'utf8'),
    readdir: p => call('readdir', p),
    stat: p => call('stat', p),
    exists: p => call('exists', p),
    mkdir: (p, o) => call('mkdir', p, !!o?.recursive),
    rm: (p, o) => call('rm', p, !!o?.recursive, !!o?.force),
    rename: (a, b) => call('rename', a, b),
    copyFile: (a, b) => call('copyFile', a, b)
  },
  childProcess: { exec: (c, o) => call('exec', c, o || {}), spawn },
  entorno: { distros: () => call('distros'), detectar: d => call('detectar', d), terminal: (exe, args, cwd, distro) => call('terminal', exe, args, cwd, distro) },
  os: { homedir: () => call('homedir'), sistema: () => call('sistema') },
  shell: { openPath: p => call('openPath', p), showItemInFolder: p => call('showItem', p) },
  notification: { show: o => call('notify', String(o?.body ?? ''), o?.tareaId || ''), alTocar: f => void (alTocar = f) },
  idx: {
    sync: l => call('idxSync', l),
    rel: q => call('idxRel', q),
    refs: id => call('idxRefs', id),
    dirs: id => call('idxDirs', id),
    arch: id => call('idxArch', id),
    uso: () => call('ultimoUso')
  },
  artifact: { leer: (link, exe, distro) => call('artifact', link, exe, distro) },
  browser: {
    launch: (exe, args) => call('launch', exe, args || []),
    procs: f => call('procs', f),
    kill: pid => call('killpid', pid),
    copiarPerfil: (src, dst) => call('perfilCopia', src, dst),
    estadoPerfil: dir => call('perfilEstado', dir)
  },
  tray: {
    set: o => {
      trayClicks.length = 0;
      const items = (o?.menu || []).map((it, i) => {
        trayClicks[i] = it.click;
        return { label: it.label || '', enabled: it.enabled !== false, sep: it.type === 'separator' };
      });
      return call('tray', o?.icon || '', o?.toolTip || o?.title || '', items);
    }
  }
} satisfies Escritorio);

// Los errores de la página van al registro de la app. La llamada 0 no espera respuesta.
const log = (m: string) => {
  try {
    window.gx_call(0, 'log', JSON.stringify([m]));
  } catch {}
};
window.addEventListener('error', e => log('error: ' + (e.error?.stack || e.message)));
window.addEventListener('unhandledrejection', e => log('promesa: ' + (e.reason?.stack || e.reason)));
window.claude = { use: async name => (name === 'desktop' ? D : null) };
