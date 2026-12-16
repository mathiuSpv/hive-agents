// Puente falso en memoria para probar servicios sin navegador.
import type { Escritorio, OpcionesExec } from '../src/puente/contrato.ts';

export interface ProcFalso {
  exe: string;
  args: string[];
  entrada: string;
  muertes: number;
  /** Dispara un evento del proceso: 'stdout', 'stderr', 'close' o 'error'. */
  ev(t: string, d: unknown): void;
}
export function escritorioFalso(archivos: Record<string, string> = {}) {
  const F: Record<string, string> = { ...archivos };
  const llamadas: string[] = [];
  const avisos: string[] = [];
  const procs: ProcFalso[] = [];
  let alEjecutar: (c: string, o: OpcionesExec) => { stdout?: string; stderr?: string; code?: number; signal?: string } = () => ({});
  let tocados: string[] = [];
  let freno: Promise<void> | undefined;
  const falta = (p: string) => Promise.reject(new Error('ENOENT: ' + p));
  const fs = {
    readFile: async (p: string) => {
      await freno;
      return F[p] ?? falta(p);
    },
    writeFile: async (p: string, d: string) => void (llamadas.push('write ' + p), (F[p] = d)),
    appendFile: async (p: string, d: string) => void (F[p] = (F[p] || '') + d),
    rename: async (a: string, b: string) => {
      llamadas.push(`rename ${a} ${b}`);
      if (F[a] == null) return falta(a);
      F[b] = F[a]!;
      delete F[a];
    },
    copyFile: async (a: string, b: string) => void (F[b] = F[a]!),
    exists: async (p: string) => p in F,
    mkdir: async () => null,
    rm: async (p: string) => void (llamadas.push('rm ' + p), delete F[p])
  };
  function spawn(exe: string, args: string[]) {
    const L: Record<string, ((d: unknown) => void)[]> = {};
    const on = (t: string) => (e: string, f: (d: unknown) => void) => void (L[t || e] ||= []).push(f);
    const p: ProcFalso = { exe, args, entrada: '', muertes: 0, ev: (t, d) => (L[t] || []).forEach(f => f(d)) };
    procs.push(p);
    return {
      pid: Promise.resolve(100 + procs.length),
      stdout: { on: on('stdout') },
      stderr: { on: on('stderr') },
      stdin: { write: async (s: string) => void (p.entrada += s), end: async () => {} },
      on: on(''),
      kill: async () => void p.muertes++,
      soltar: async () => {}
    };
  }
  const D = {
    fs,
    childProcess: { spawn, exec: async (c: string, o: OpcionesExec = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, truncated: false, ...alEjecutar(c, o) }) },
    proc: { arbol: async () => [] },
    idx: { sync: async () => 0, rel: async () => [], dirs: async () => [], refs: async () => [], arch: async () => tocados },
    notification: { show: async (o: { body: string }) => void avisos.push(o.body), alTocar: () => {} },
    tray: { set: async () => true },
    browser: { procs: async () => '' }
  } as unknown as Escritorio;
  Object.assign(globalThis, { window: { claude: { use: async () => D } }, document: { hidden: false } });
  return {
    F,
    llamadas,
    avisos,
    procs,
    /** Las lecturas esperan a que p termine. */
    frenarLectura: (p: Promise<void>) => void (freno = p),
    /** Qué contesta childProcess.exec. */
    ejecuta: (f: typeof alEjecutar) => void (alEjecutar = f),
    /** Los archivos que el índice dice que tocó cualquier tarea, como los guarda Go: en minúsculas y con barras invertidas. */
    toco: (...rutas: string[]) => void (tocados = rutas)
  };
}
