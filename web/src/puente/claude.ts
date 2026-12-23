// Procesos de claude: argumentos, lectura de su salida y cierre de los que quedan vivos después de terminar el turno.
import { isRes, type Evento, type InfoUso } from '../base/eventos.ts';
import { enLinux } from '../base/sistema.ts';
import type { InfoProceso, Proceso } from './contrato.ts';
import { D } from './escritorio.ts';
import { anotarLinea } from './persistencia.ts';

interface OpcionesClaude {
  nueva: boolean;
  sesion: string;
  modelo?: string;
  agente?: string | null;
  /** El texto de sistema y el nombre solo se mandan en una sesión nueva. */
  sistema?: string;
  nombre?: string;
  modo?: string;
  tools?: string;
  permisos?: string[];
  /** Lo que se aprobó para este turno, como lo arma regla(): vale solo para ese comando, letra por letra. */
  exactos?: string[];
  /** Además de las herramientas nativas, que no van nunca. */
  denegar?: string[] | null;
  mcp?: string | null;
  dirs?: string[];
}
export interface FinClaude {
  code: number;
  err: string;
  /** Terminó el turno pero el proceso seguía vivo. */
  suelto: boolean;
}
export interface Corrida {
  exe: string;
  cwd: string;
  /** Corre en esa distro de WSL: exe y cwd son de ahí. */
  distro?: string;
  a: string[];
  prompt: string;
  /** Nombre del registro donde se guarda la salida. */
  log?: string;
  alUso(i?: InfoUso): void;
  onEvent(o: Evento): void;
  onFin(f: FinClaude): void;
}
export interface ProcClaude extends Proceso {
  cerrado: Promise<number>;
  suelto?: boolean;
}

/**
 * Lo que Claude Code trae para repetir, programar u orquestar por su cuenta. Se saca de todos los turnos: gasta sin que el tablero lo muestre, no
 * respeta pausas ni límites y HiveAgents cierra el proceso antes de que el próximo despertar llegue.
 */
const NATIVAS = ['ScheduleWakeup', 'CronCreate', 'CronDelete', 'CronList', 'Workflow', 'RemoteTrigger'],
  SKILLS = ['loop', 'schedule'];
const SIN_NATIVAS = [...NATIVAS, ...SKILLS.flatMap(s => [`Skill(${s})`, `Skill(${s} *)`])];
/** Si lo que se denegó es una de esas. Aprobarlo no serviría: el bloqueo le gana a cualquier permiso. */
export const esNativa = (tool: string, input?: { [k: string]: unknown }) => NATIVAS.includes(tool) || (tool === 'Skill' && SKILLS.includes(String(input?.skill || '').replace(/^\//, '')));

const PREFIJO = ['-p', '--output-format', 'stream-json', '--verbose', '--permission-prompts', 'none'];

const EXACTA = /^(Bash|PowerShell)\(([\s\S]+)\)$/;
const APROBAR = JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } });
const comillas = (s: string) => `'${s.replaceAll("'", "'\\''")}'`;
/**
 * Los comandos aprobados van en un hook que contesta el pedido de permiso, no en --allowedTools: ahí un ")" suelto (el de un case) no deja arrancar
 * a claude, un * dejaría pasar otros comandos y hay comandos que ninguna regla habilita. El hook compara el comando como viene en el JSON: adentro
 * de un texto las comillas van escapadas, así que "command":"..." solo puede ser el comando entero. Las barras
 * invertidas se cambian de los dos lados por un carácter que un JSON nunca trae suelto: el sh de Git en Windows junta dos seguidas en una.
 * Lo de --disallowedTools le sigue ganando.
 */
function ajustesExactos(reglas: string[]) {
  const PermissionRequest = reglas.map(r => {
    const [, matcher, comando] = EXACTA.exec(r)!;
    return { matcher, hooks: [{ type: 'command', command: `case "$(tr '\\134' '\\036')" in *${comillas('"command":' + JSON.stringify(comando).replaceAll('\\', '\x1e'))}*) echo '${APROBAR}';; esac` }] };
  });
  return JSON.stringify({ hooks: { PermissionRequest } });
}
/** Si claude no llegó a arrancar por cómo se le pasaron los permisos: no los entendió, o no entran en la línea de comandos. */
export const fallaPorPermiso = (err: string) => /--allowed-?tools|--settings|argument list too long|(filename|extension|command line) is too long|demasiado larg/i.test(err);

export function args(o: OpcionesClaude) {
  const a = [...PREFIJO];
  a.push(...(o.nueva ? ['--session-id', o.sesion] : ['--resume', o.sesion]));
  if (o.modelo) a.push('--model', o.modelo);
  if (o.agente) a.push('--agent', o.agente);
  if (o.nueva && o.sistema) a.push('--append-system-prompt', o.sistema);
  if (o.nueva && o.nombre) a.push('-n', o.nombre);
  if (o.modo === 'skip') a.push('--dangerously-skip-permissions');
  else if (o.modo) a.push('--permission-mode', o.modo);
  if (o.tools) a.push('--tools', o.tools);
  const exactos = o.exactos || [],
    comandos = exactos.filter(r => EXACTA.test(r)),
    permisos = [...new Set([...(o.permisos || []), ...exactos.filter(r => !EXACTA.test(r))])];
  if (permisos.length) a.push('--allowedTools', ...permisos);
  if (comandos.length) a.push('--settings', ajustesExactos(comandos));
  a.push('--disallowedTools', ...(o.denegar || []), ...SIN_NATIVAS);
  if (o.mcp) a.push('--strict-mcp-config', '--mcp-config', o.mcp);
  if (o.dirs?.length) a.push('--add-dir', ...o.dirs);
  return a;
}
/** Un turno suelto que solo lee: no guarda la sesión y no carga los MCP. */
export function argsLectura(modelo: string, tools: string, permitidos: string[] = []) {
  const a = [...PREFIJO, '--no-session-persistence', '--model', modelo, '--tools', tools];
  if (permitidos.length) a.push('--allowedTools', ...permitidos);
  return [...a, '--permission-mode', 'default', '--strict-mcp-config'];
}
/** El archivo donde claude guarda la sesión, si está. casa es la carpeta personal de su entorno, vista desde HiveAgents. Falla si no se pudo mirar. */
export async function archivoSesion(casa: string, sesion: string) {
  const dir = `${casa}/.claude/projects`;
  let L: Awaited<ReturnType<typeof D.fs.readdir>>;
  try {
    L = await D.fs.readdir(dir);
  } catch (e) {
    // Una distro que no contesta también da ENOENT: no es lo mismo que no tener sesiones.
    if ((e as Error).message.startsWith('ENOENT') && (await D.fs.exists(casa))) return;
    throw e;
  }
  const F = L.filter(c => c.isDirectory).map(c => `${dir}/${c.name}/${sesion}.jsonl`),
    esta = await Promise.all(F.map(f => D.fs.exists(f)));
  return F.find((_, i) => esta[i]);
}
/** Cuántos bytes tiene la sesión: lo que se mande ahora queda después. */
export async function largoSesion(casa: string, sesion: string) {
  const f = await archivoSesion(casa, sesion);
  return f ? (await D.fs.stat(f)).size : 0;
}
/** Cuánto puede tardar claude en escribir en la sesión lo que ya recibió o contestó. Son unos 100 ms. */
export const SESION_GRACIA = 1000;
/** Si claude llegó a guardar ese mensaje en la sesión. Falla si no se pudo mirar. */
export async function llegoASesion(casa: string, { sesion, texto, desde }: { sesion: string; texto: string; desde: number }) {
  const f = await archivoSesion(casa, sesion);
  if (!f) return false;
  const bytes = new TextEncoder().encode(await D.fs.readFile(f, 'utf8'));
  let enCola = false;
  for (const l of new TextDecoder().decode(bytes.subarray(desde)).split('\n')) {
    let o: Evento & { operation?: string; content?: unknown; isMeta?: boolean };
    try {
      o = JSON.parse(l);
    } catch {
      continue;
    }
    // Los comandos (/algo) se guardan transformados. El texto original está solo en el aviso de que entró a la cola, que no alcanza: va antes de guardarlo.
    if (o.type === 'queue-operation' && o.operation === 'enqueue') enCola = o.content === texto;
    if (o.type !== 'user' || o.isMeta) continue;
    const c: unknown = o.message?.content;
    if (c === texto || (enCola && typeof c === 'string' && c.startsWith('<command-'))) return true;
  }
  return false;
}
export const RES_GRACIA = 1500;
export const SALIDA_GRACIA = 20e3;
export const sueltos = new Map<string, ProcClaude>();
const sesDe = (a: string[]) => {
  for (const k of ['--resume', '--session-id']) {
    const i = a.indexOf(k);
    if (i >= 0) return a[i + 1];
  }
  return null;
};
const ruidoProc = (h: Pick<InfoProceso, 'nombre' | 'cmd'>) =>
  /^conhost\.exe$/i.test(h.nombre || '') || /@playwright[\\/]mcp|mcp-server|[\\/]mcp[\\/]/i.test(h.cmd || '');
export async function liberarSesion(sid?: string | null) {
  const c = sid && sueltos.get(sid);
  if (!c) return;
  c.kill().catch(() => {});
  await Promise.race([c.cerrado, new Promise(r => setTimeout(r, 8000))]);
  if (sueltos.get(sid) === c) sueltos.delete(sid);
}
export function lanzarClaude({ exe, cwd, distro, a, prompt, log, alUso, onEvent, onFin }: Corrida) {
  const sid = sesDe(a);
  if (sid && sueltos.has(sid)) {
    sueltos
      .get(sid)!
      .kill()
      .catch(() => {});
    sueltos.delete(sid);
  }
  let listo!: (code: number) => void;
  const c: ProcClaude = Object.assign(D.childProcess.spawn(exe, a, distro ? { cwd, distro } : { cwd }), { cerrado: new Promise<number>(r => (listo = r)) });
  let buf = '',
    err = '',
    fin = false,
    finRes: ReturnType<typeof setTimeout> | undefined,
    salio = false;
  const linea = (l: string) => {
    let o: Evento;
    try {
      o = JSON.parse(l);
    } catch {
      if (log) anotarLinea(log, l);
      return;
    }
    o._t = Date.now();
    if (log) anotarLinea(log, JSON.stringify(o));
    if (fin) return;
    if (o.type === 'rate_limit_event') alUso(o.rate_limit_info);
    onEvent(o);
    if (!isRes(o) && o.type !== 'rate_limit_event') {
      clearTimeout(finRes);
      finRes = undefined;
    } else if (isRes(o)) {
      clearTimeout(finRes);
      finRes = setTimeout(() => soltar(o), RES_GRACIA);
    }
  };
  const nota = (s: string, x: object) => {
    if (log) anotarLinea(log, JSON.stringify({ type: 'gestos', k: 'sis', s, t: Date.now(), ...x }));
  };
  const soltar = (o: Evento) => {
    if (fin || salio) return;
    c.suelto = true;
    if (sid) sueltos.set(sid, c);
    c.soltar().catch(() => {});
    end(o.is_error ? 1 : 0);
    setTimeout(async () => {
      if (salio) return;
      const pid = await c.pid;
      let L: InfoProceso[] = [];
      try {
        if (pid) L = (await c.arbol()) || [];
      } catch {}
      if (salio) return;
      const quedan = L.filter(h => !ruidoProc(h)).map(h => ({ pid: h.pid, nombre: h.nombre, cmd: String(h.cmd || '').slice(0, 400) }));
      nota(
        `${distro || enLinux() ? 'claude' : 'claude.exe'} (PID ${pid}${distro ? ' de ' + distro : ''}) siguió vivo ${Math.round((RES_GRACIA + SALIDA_GRACIA) / 1000)} s después del result; HiveAgents lo cerró sin tocar sus procesos hijos.${quedan.length ? ' Quedaron corriendo: ' + quedan.map(h => `${h.nombre} PID ${h.pid}: ${h.cmd}`).join(' | ') : ''}`,
        { pid, procesos: quedan }
      );
      c.kill().catch(() => {});
    }, SALIDA_GRACIA);
  };
  c.stdout.on('data', ch => {
    buf += ch;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const l = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (l) linea(l);
    }
  });
  c.stderr.on('data', ch => {
    err = (err + ch).slice(-2000);
  });
  const end = (code: number, e?: string) => {
    if (fin) return;
    clearTimeout(finRes);
    if (buf.trim()) {
      const b = buf.trim();
      buf = '';
      linea(b);
    }
    fin = true;
    onFin({ code, err: e || err, suelto: !!c.suelto });
  };
  c.on('close', code => {
    salio = true;
    listo(code);
    if (sid && sueltos.get(sid) === c) sueltos.delete(sid);
    end(code);
  });
  c.on('error', e => {
    salio = true;
    listo(-1);
    end(-1, e.message);
  });
  c.stdin
    .write(prompt)
    .then(() => c.stdin.end())
    .catch(() => {});
  return c;
}
