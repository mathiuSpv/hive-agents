// Rutas de un mismo archivo en sus tres formas: C:\..., /mnt/c/... y \\wsl.localhost\<distro>\...
// En Linux hay una sola forma, y distingue mayúsculas.
import { enLinux } from './sistema.ts';

/** Una carpeta, escrita como en el sistema de HiveAgents o '~' (la personal), y la distro donde se trabaja con ella ('' es ese sistema). */
export interface Lugar {
  ruta: string;
  distro: string;
}
/** Un archivo del disco de Windows (letra) o de una distro; resto empieza con / o está vacío. */
type Partes = { letra: string; resto: string } | { distro: string; resto: string };
const UNC_WSL = /^[\\/]{2}(?:wsl\.localhost|wsl\$)[\\/]([\w.-]+)(?=[\\/]|$)(.*)$/is;

function partir(ruta: string, distro: string): Partes | null {
  const u = UNC_WSL.exec(ruta);
  if (u) return partir(u[2]!.replace(/\\/g, '/') || '/', u[1]!);
  const w = /^([a-z]):(?:[\\/](.*))?$/is.exec(ruta);
  if (w) return { letra: w[1]!, resto: w[2] ? '/' + w[2].replace(/\\/g, '/') : '' };
  const m = /^\/mnt\/([a-z])(\/.*)?$/s.exec(ruta);
  if (m) return { letra: m[1]!, resto: m[2] || '' };
  return ruta.startsWith('/') && !ruta.startsWith('//') ? { distro, resto: ruta } : null;
}
/**
 * La ruta como se escribe en Windows o en Linux. distro es la que la usa: dice de quién es una ruta de Linux que no está
 * en /mnt, y en la forma de Linux, desde dónde se la mira. null si no es una ruta absoluta o no se ve desde ahí.
 */
export function rutaEn(forma: 'windows' | 'linux', ruta: string, distro = ''): string | null {
  const p = partir(ruta, distro);
  if (!p) return null;
  const resto = p.resto.replace(/\/+$/, '');
  if ('letra' in p) return forma === 'linux' ? `/mnt/${p.letra.toLowerCase()}${resto}` : `${p.letra.toUpperCase()}:${resto.replace(/\//g, '\\') || '\\'}`;
  if (!p.distro) return null;
  if (forma === 'windows') return `\\\\wsl.localhost\\${p.distro}${resto.replace(/\//g, '\\') || '\\'}`;
  return p.distro.toLowerCase() === (distro || p.distro).toLowerCase() ? resto || '/' : null;
}
/** La ruta como la usa HiveAgents en su sistema. distro es la de quien la escribió. null si no es absoluta. */
export function rutaLocal(ruta: string, distro = ''): string | null {
  if (!enLinux()) return rutaEn('windows', ruta, distro);
  return ruta.startsWith('/') ? ruta.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1') : null;
}
/** Con las barras del sistema y sin la del final. */
export const normP = (p: unknown) => {
  const s = String(p || '').trim();
  return enLinux() ? s.replace(/(.)\/+$/, '$1') : s.replace(/\//g, '\\').replace(/\\+$/, '');
};
/** Agrega partes a una carpeta con la barra del sistema. */
export const unir = (carpeta: string, ...partes: string[]) =>
  enLinux() ? [carpeta.replace(/\/+$/, ''), ...partes].join('/') : [carpeta.replace(/[\\/]+$/, ''), ...partes].join('\\');
/** El último tramo de la ruta. */
export const nombreDe = (ruta: string) =>
  ruta
    .split(enLinux() ? '/' : /[\\/]/)
    .filter(Boolean)
    .pop() || '';
/** Igual para dos formas de escribir la misma carpeta de HiveAgents. A diferencia de claveRuta, distingue las distros. */
export const claveCarpeta = (ruta: string) => (enLinux() ? (rutaLocal(ruta) ?? ruta) : (rutaEn('windows', ruta) || ruta).toLowerCase());
/** La distro donde está la carpeta, o '' si está en el disco de Windows. */
export function distroDe(ruta: string) {
  const p = partir(ruta, '');
  return p && 'distro' in p ? p.distro : '';
}
/** Igual para todas las formas de una ruta, conservando las mayúsculas. Acepta también las del índice (\home\... o \mnt\c\...). */
const pareja = (ruta: string) => {
  const r = /^\\(?!\\)/.test(ruta) ? ruta.replace(/\\/g, '/') : ruta,
    p = partir(r, '');
  return p ? ('letra' in p ? p.letra.toLowerCase() + ':' : '') + p.resto : r.replace(/\\/g, '/');
};
/** Para comparar rutas de archivo, vengan de git, de un agente en WSL o de uno en Windows. */
export const claveRuta = (ruta: string) => (enLinux() ? ruta : pareja(ruta).toLowerCase());
/** El archivo visto desde la carpeta que lo contiene, o como vino si está en otro lado. */
export function relativa(archivo: string, carpeta: string) {
  if (enLinux()) {
    const base = carpeta.replace(/\/+$/, '') + '/';
    return carpeta && archivo.startsWith(base) ? archivo.slice(base.length) : archivo;
  }
  const c = carpeta && pareja(carpeta).replace(/\/+$/, '') + '/',
    a = pareja(archivo);
  if (!c || !a.toLowerCase().startsWith(c.toLowerCase())) return archivo;
  const r = a.slice(c.length);
  return archivo.includes('\\') ? r.replace(/\//g, '\\') : r;
}
