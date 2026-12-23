// Puente falso en memoria para probar servicios sin navegador.
import type { Deteccion, Escritorio, OpcionesExec } from '../src/puente/contrato.ts';

export interface ProcFalso {
  exe: string;
  args: string[];
  o: OpcionesExec;
  entrada: string;
  muertes: number;
  /** Dispara un evento del proceso: 'stdout', 'stderr', 'close' o 'error'. */
  ev(t: string, d: unknown): void;
}
/** Los comandos aprobados que se le pasaron a claude, como Bash(<comando>). Van en un hook, dentro de --settings. */
export function aprobados(args: string[]): string[] {
  const i = args.indexOf('--settings');
  if (i < 0) return [];
  const L = JSON.parse(args[i + 1]!).hooks.PermissionRequest as { matcher: string; hooks: { command: string }[] }[];
  return L.map(h => {
    const m = /^case "\$\(tr '\\134' '\\036'\)" in \*'"command":([\s\S]*)'\*\) echo /.exec(h.hooks[0]!.command)!;
    return `${h.matcher}(${JSON.parse(m[1]!.replaceAll("'\\''", "'").replaceAll('\x1e', '\\'))})`;
  });
}
export function escritorioFalso(archivos: Record<string, string> = {}, sistema: 'windows' | 'linux' = 'windows') {
  const F: Record<string, string> = { ...archivos };
  const llamadas: string[] = [];
  const avisos: string[] = [];
  const procs: ProcFalso[] = [];
  let alEjecutar: (c: string, o: OpcionesExec) => { stdout?: string; stderr?: string; code?: number; signal?: string } = () => ({});
  let tocados: string[] = [];
  let detecta: Record<string, Partial<Deteccion>> = {};
  const miradas: string[] = [];
  const terminales: unknown[][] = [];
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
    exists: async (p: string) => p === '~' || Object.keys(F).some(f => f === p || f.startsWith(p + '/') || f.startsWith(p + '\\')),
    stat: async (p: string) => (p in F ? { size: Buffer.byteLength(F[p]!) } : falta(p)),
    readdir: async (p: string) => {
      const L = new Map<string, boolean>();
      // Con la barra de Linux o la de Windows, como el puente de verdad.
      for (const f of Object.keys(F))
        if (f.startsWith(p + '/') || f.startsWith(p + '\\')) L.set(f.slice(p.length + 1).split(/[\\/]/)[0]!, /[\\/]/.test(f.slice(p.length + 1)));
      return L.size ? [...L].map(([name, dir]) => ({ name, isDirectory: dir, isFile: !dir, isSymbolicLink: false })) : falta(p);
    },
    mkdir: async () => null,
    rm: async (p: string) => void (llamadas.push('rm ' + p), delete F[p])
  };
  function spawn(exe: string, args: string[], o: OpcionesExec = {}) {
    const L: Record<string, ((d: unknown) => void)[]> = {};
    const on = (t: string) => (e: string, f: (d: unknown) => void) => void (L[t || e] ||= []).push(f);
    const p: ProcFalso = { exe, args, o, entrada: '', muertes: 0, ev: (t, d) => (L[t] || []).forEach(f => f(d)) };
    procs.push(p);
    return {
      pid: Promise.resolve(100 + procs.length),
      stdout: { on: on('stdout') },
      stderr: { on: on('stderr') },
      stdin: { write: async (s: string) => void (p.entrada += s), end: async () => {} },
      on: on(''),
      kill: async () => void p.muertes++,
      soltar: async () => {},
      arbol: async () => []
    };
  }
  const D = {
    fs,
    os: { homedir: async () => '', sistema: async () => sistema },
    childProcess: { spawn, exec: async (c: string, o: OpcionesExec = {}) => ({ stdout: '', stderr: '', code: 0, signal: null, truncated: false, ...alEjecutar(c, o) }) },
    entorno: {
      distros: async () => Object.keys(detecta).filter(d => d !== 'windows'),
      detectar: async (d: string) => {
        miradas.push(d);
        return { claude: '', git: '', home: '', casa: '', path: '', falla: '', ...(detecta[d || 'windows'] || { falla: 'no hay' }) };
      },
      terminal: async (...a: unknown[]) => void terminales.push(a)
    },
    idx: { sync: async () => 0, rel: async () => [], dirs: async () => [], refs: async () => [], arch: async () => tocados },
    notification: { show: async (o: { body: string }) => void avisos.push(o.body), alTocar: () => {} },
    tray: { set: async () => true },
    browser: { procs: async () => '' }
  } as unknown as Escritorio;
  Object.assign(globalThis, { window: { claude: { use: async () => D } }, document: { hidden: false } });
  return {
    F,
    /** claude guarda en su sesión lo que recibió ese proceso, como el real: un momento después de avisar init. casa es la de su entorno; con enCola, se cortó antes de guardarlo. */
    guardaSesion: (p: Pick<ProcFalso, 'args' | 'entrada'>, { casa = '~', enCola = false } = {}) => {
      const i = p.args.findIndex(a => a === '--resume' || a === '--session-id'),
        f = `${casa}/.claude/projects/C--demo/${p.args[i + 1]}.jsonl`,
        comando = /^\/(\S+)/.exec(p.entrada)?.[1],
        content = comando ? `<command-message>${comando}</command-message>\n<command-name>/${comando}</command-name>` : p.entrada;
      const L: object[] = [{ type: 'queue-operation', operation: 'enqueue', content: p.entrada }, { type: 'queue-operation', operation: 'dequeue' }];
      if (!enCola) L.push({ type: 'user', message: { role: 'user', content } }, { type: 'user', isMeta: true, message: { role: 'user', content: 'ñ' } });
      F[f] = (F[f] || '') + L.map(l => JSON.stringify(l) + '\n').join('');
    },
    llamadas,
    avisos,
    procs,
    /** Las lecturas esperan a que p termine. */
    frenarLectura: (p: Promise<void>) => void (freno = p),
    /** Las distros por las que se preguntó ('' es Windows) y las terminales que se abrieron. */
    miradas,
    terminales,
    /** Qué hay en 'windows' y en cada distro. Lo que no se nombra no se puede mirar. */
    hay: (x: typeof detecta) => void (detecta = x),
    /** Qué contesta childProcess.exec. */
    ejecuta: (f: typeof alEjecutar) => void (alEjecutar = f),
    /** Los archivos que el índice dice que tocó cualquier tarea, como los guarda Go: en minúsculas y con barras invertidas. */
    toco: (...rutas: string[]) => void (tocados = rutas)
  };
}
