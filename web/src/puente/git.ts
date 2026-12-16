// Comandos de git y de las CLI de GitHub y Azure en la carpeta de un repo, con los programas del entorno donde se trabaja.
// Los repos que están dentro de WSL se atienden siempre en su distro: el git de Windows no los toma como propios.
import { distroDe, rutaEn, type Lugar } from '../base/rutas.ts';
import { enLinux, nomSistema } from '../base/sistema.ts';
import { D } from './escritorio.ts';

export interface Salida {
  code: number;
  /** Sin recortar: en git status el primer espacio importa. */
  out: string;
  err: string;
}
interface Pedido {
  timeout?: number;
  /** Carga el perfil de la distro: gh y az suelen estar en ~/.local/bin, que solo se agrega ahí. */
  perfil?: boolean;
}
/** La distro y la ruta de Linux, o null si le toca a los programas de este sistema. */
function enWsl({ ruta, distro }: Lugar) {
  const d = distroDe(ruta) || distro;
  if (!d) return null;
  if (ruta === '~') return { distro: d, ruta };
  const r = rutaEn('linux', ruta, d);
  if (!r) throw new Error(`no se puede entrar a la carpeta ${ruta} desde ${d} (WSL)`);
  return { distro: d, ruta: r };
}
const comillasSh = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;
/** Para la consola del sistema: sh o cmd.exe. */
const comillas = (s: string) => (/^[\w./:=@{}-]+$/.test(s) ? s : enLinux() ? comillasSh(s) : `"${s}"`);

/** Corre un programa en la carpeta. Falla si no llegó a correr o si pasó el tiempo; el código de salida lo mira quien llama. */
async function correr(lugar: Lugar, programa: string, args: string[], { timeout = 20000, perfil }: Pedido = {}): Promise<Salida> {
  const w = enWsl(lugar),
    carpeta = lugar.ruta,
    // En inglés, para reconocer los mensajes de git.
    env = { LC_ALL: 'C', WSL_UTF8: '1' };
  // El script va por la entrada: así cmd.exe no toca comillas, % ni paréntesis.
  const r = await (
    w
      ? D.childProcess.exec(`wsl.exe -d ${w.distro} --exec sh ${perfil ? '-ls' : '-s'}`, {
          timeout,
          env,
          input: `export LC_ALL=C; cd ${w.ruta === '~' ? '' : comillasSh(w.ruta)} || exit 125\nexec ${[programa, ...args].map(comillasSh).join(' ')} </dev/null\n`
        })
      : // cmd.exe no acepta una carpeta de red como actual; git sí, con -C.
        programa === 'git'
        ? D.childProcess.exec(`git -C ${enLinux() ? comillasSh(carpeta) : `"${carpeta}"`} ${args.map(comillas).join(' ')}`, { timeout, env })
        : D.childProcess.exec([programa, ...args].map(comillas).join(' '), { cwd: carpeta, timeout, env })
  );
  if (r.signal) throw new Error(`${programa} no respondió en ${timeout / 1000} s`);
  return { code: r.code, out: String(r.stdout || ''), err: String(r.stderr || '').trim() };
}
export const git = (lugar: Lugar, args: string[], o?: Pedido) => correr(lugar, 'git', args, o);
/** La salida de un git que tiene que andar. */
export async function gitOk(lugar: Lugar, args: string[], o?: Pedido) {
  const r = await git(lugar, args, o);
  if (r.code !== 0) throw await falla(lugar, r);
  return r.out;
}
async function falla(lugar: Lugar, r: Salida) {
  const w = enWsl(lugar);
  // cmd.exe avisa que no encontró el programa con el mismo código 1 que usa git, y en el idioma de Windows.
  const falta = w || enLinux() ? r.code === 127 : r.code === 9009 || (r.code === 1 && (await D.childProcess.exec('where git', { timeout: 5000 })).code !== 0);
  if (falta) return new Error(w ? `git no está instalado en ${w.distro} (WSL)` : `git no está instalado en ${nomSistema()} o no está en el PATH`);
  if (r.code === 125) return new Error(`no se puede entrar a la carpeta ${lugar.ruta}`);
  return new Error((r.err || r.out).trim().slice(-300) || `git terminó con código ${r.code}`);
}
/** false si git anda pero la carpeta no es un repo. */
export async function esRepo(lugar: Lugar) {
  const r = await git(lugar, ['rev-parse', '--is-inside-work-tree']);
  if (r.code === 0) return r.out.trim() === 'true';
  if (/not a git repository/i.test(r.err)) return false;
  throw await falla(lugar, r);
}
/** Cuántos PR salieron de la rama, o null si no se pudo averiguar o el remoto no es de GitHub ni de Azure DevOps. */
export async function contarPr(lugar: Lugar, remoto: string, rama: string) {
  const r = await (
    /github\.com/i.test(remoto)
      ? correr(lugar, 'gh', ['pr', 'list', '--head', rama, '--state', 'all', '--json', 'number', '--jq', 'length'], { perfil: true })
      : /dev\.azure\.com|visualstudio\.com/i.test(remoto)
        ? correr(
            lugar,
            'az',
            ['repos', 'pr', 'list', '--source-branch', rama, '--status', 'all', '--top', '1', '--detect', 'true', '--query', 'length(@)', '-o', 'tsv'],
            { perfil: true, timeout: 30000 }
          )
        : Promise.resolve(null)
  ).catch(() => null);
  // El perfil de la distro puede escribir algo antes.
  const n = r?.code === 0 ? r.out.trim().split(/\s+/).pop() : '';
  return n && /^\d+$/.test(n) ? Number(n) : null;
}
/** gh o az en la carpeta, con los argumentos ya validados por quien llama. */
export const cliExterna = (lugar: Lugar, programa: 'gh' | 'az', args: string[]) => correr(lugar, programa, args, { perfil: true, timeout: 60000 });
export async function nuevoWorktree(repo: Lugar, dir: string, rama: string) {
  await gitOk(repo, ['worktree', 'add', enWsl({ ...repo, ruta: dir })?.ruta ?? dir, '-b', rama], { timeout: 60000 });
}
