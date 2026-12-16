// Archivos que se abren, se muestran o se adjuntan.
import { type Tarea } from '../dominio/tipos.ts';
import { emitir } from '../base/bus.ts';
import { rutaEn, type Lugar } from '../base/rutas.ts';
import { DIR } from '../base/constantes.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { EXT_VER } from '../dominio/constantes.ts';
import { distroEn, entDe, entGeneral, rutaPara } from '../dominio/entornos.ts';
import { home } from '../dominio/estado.ts';
import { agente } from '../dominio/tareas.ts';
import { D } from '../puente/escritorio.ts';
import { rutasReales } from '../puente/soltados.ts';
import { guardar } from './guardado.ts';

/** Las rutas pueden venir en formato de Windows o de Linux: un agente de WSL escribe las de su distro. */
export async function abrirArchivos(R: unknown[], t: Tarea | null) {
  const distro = distroEn(t ? entDe(t) : entGeneral()),
    ok: string[] = [],
    mal: string[] = [];
  for (const r0 of R.slice(0, 6)) {
    const s = String(r0 || '').trim(),
      r = rutaEn('windows', s, distro);
    if (!r || /["%^&|<>\r\n]/.test(r)) {
      mal.push(s + ' (ruta no válida)');
      continue;
    }
    let st = null;
    try {
      st = await D.fs.stat(r);
    } catch {}
    if (!st) {
      mal.push(r + ' (no existe)');
      continue;
    }
    if (!st.isDirectory && !EXT_VER.test(r)) {
      mal.push(r + ' (ese tipo de archivo no se abre)');
      continue;
    }
    try {
      await D.shell.openPath(r);
      ok.push(r);
    } catch (e) {
      mal.push(r + ' (' + (e as Error).message + ')');
    }
  }
  if (ok.length) {
    chatSis(
      `${t ? '**' + agente(t) + '** (' + t.titulo + ')' : 'El Orquestador'} te abrió ${ok.length === 1 ? 'este archivo' : 'estos archivos'}. Si no lo ves, usá el botón.`,
      { archivos: ok }
    );
    if (t) feed(t, 'ok', 'Te abrió: ' + ok.join(', '));
  }
  if (mal.length) {
    chatSis('No pude abrir' + (t ? ' lo que mandó ' + agente(t) : '') + ': ' + mal.join('; '));
    if (t) feed(t, 'al', 'No pude abrir: ' + mal.join('; '));
  }
  guardar();
  emitir('todo');
  return mal.length ? 'No pude abrir: ' + mal.join('; ') : 'ok';
}
async function copiaAdjunto(f: File) {
  if (f.size > 50e6) throw new Error('pesa más de 50 MB');
  const b = new Uint8Array(await f.arrayBuffer());
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  const n = `${Date.now()}-${(f.name || 'pegado.' + ((f.type.split('/')[1] || 'bin').replace(/\W/g, '') || 'bin')).replace(/[\\/:*?"<>|\s]+/g, '_')}`;
  await D.fs.mkdir(`${DIR}/adjuntos`, { recursive: true }).catch(() => {});
  await D.fs.writeFile(`${DIR}/adjuntos/${n}`, btoa(s), 'base64');
  return `${home}\\.gestos\\adjuntos\\${n}`;
}
/** Las carpetas de los archivos que nombra el texto y que están fuera del lugar de trabajo, como las ve ese entorno. */
export async function dirsAdjuntos(s: string, { ruta: base, distro }: Lugar) {
  const R = new Set<string>(),
    b = String(base || '')
      .replace(/\//g, '\\')
      .replace(/\\?$/, '\\')
      .toLowerCase();
  for (const m of String(s || '').matchAll(/"((?:[A-Za-z]:|\\\\wsl(?:\.localhost|\$))\\[^"\r\n]+)"|(?:^|[\s(])((?:[A-Za-z]:|\\\\wsl(?:\.localhost|\$))\\[^\s"'()<>|]+)/g)) {
    if (R.size >= 8) break;
    const r = (m[1] || m[2])!.replace(/[.,;:]+$/, '');
    let st = null;
    try {
      st = await D.fs.stat(r);
    } catch {}
    if (!st) continue;
    const d = st.isDirectory ? r : r.replace(/\\[^\\]+$/, '');
    if (!(d + '\\').toLowerCase().startsWith(b)) R.add(d);
  }
  return [...R].map(r => rutaPara(distro, r));
}
export const abrirRuta = (r: string) => D.shell.openPath(r);
export const mostrarRuta = (r: string) => D.shell.showItemInFolder(r);
/** Ruta de cada archivo soltado o pegado. Los que no tienen una, como una captura, se copian a ~/.gestos/adjuntos. */
export async function rutasDe(F: File[]) {
  if (!F.length) return [];
  const R = await rutasReales(F),
    out: string[] = [];
  for (const [i, f] of F.entries()) {
    try {
      out.push(R[i] || (await copiaAdjunto(f)));
    } catch (e) {
      emitir('mensaje', `No pude adjuntar ${f.name || 'el archivo'}: ${(e as Error).message}`);
    }
  }
  return out;
}
