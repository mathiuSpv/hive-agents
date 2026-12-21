// Lee los revisores del comité que la persona escribió en .md: los suyos, de la carpeta personal de cada entorno (como los roles de
// ~/.claude/agents), y los de cada proyecto. Un archivo que no sirve no rompe nada: se ignora, sigue el que había y se avisa una vez.
import { emitir } from '../base/bus.ts';
import { nombreDe, unir } from '../base/rutas.ts';
import { chatSis } from '../dominio/chat.ts';
import { entProy } from '../dominio/entornos.ts';
import { CARPETA_REV, FABRICA, claveProyecto, claveUsuario, leerRevisor, ponerLeidos, type Capa, type Leido } from '../dominio/revisores.ts';
import type { IdEntorno, Proyecto } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { detectar, enUso } from './entornos.ts';

const avisados = new Set<string>();
/** Un aviso en el chat, una vez por sesión. */
export function avisarRevisores(txt: string) {
  if (avisados.has(txt)) return;
  avisados.add(txt);
  chatSis('⚠️ ' + txt);
  emitir('todo');
}
/** Los .md de una carpeta, por nombre de archivo. Si la carpeta no existe no hay ninguno; si no se pudo leer, undefined: queda lo que había. */
async function leerCarpeta(dir: string, capa: Capa): Promise<Leido[] | undefined> {
  let E;
  try {
    E = await D.fs.readdir(dir);
  } catch (e) {
    const m = String((e as Error)?.message || e);
    if (m.startsWith('ENOENT')) return [];
    avisarRevisores(`No pude leer la carpeta de revisores del comité ${dir} (${m}): sigo con lo que había leído antes.`);
    return undefined;
  }
  const L: Leido[] = [];
  for (const a of E.filter(a => (a.isFile || a.isSymbolicLink) && /\.md$/i.test(a.name)).sort((x, y) => (x.name < y.name ? -1 : 1))) {
    const archivo = unir(dir, a.name);
    const [r, cambio] = await Promise.all([
      D.fs.readFile(archivo, 'utf8').then(
        s => leerRevisor(s, archivo, capa),
        (e: Error) => ({ error: 'no lo pude leer (' + e.message + ')' })
      ),
      D.fs.stat(archivo).then(
        x => x?.mtimeMs || undefined,
        () => undefined
      )
    ]);
    if ('error' in r) {
      const n = ('nombre' in r && r.nombre) || a.name.slice(0, -3).toLowerCase(),
        sigue = capa === 'proyecto' ? ' Sigue el que había sin este archivo.' : FABRICA.some(f => f.nombre === n) ? ` Sigue el de fábrica (${n}).` : '';
      avisarRevisores(`El revisor del comité de ${archivo} no se usa: ${r.error}.${sigue}`);
      continue;
    }
    const ya = L.findIndex(x => x.nombre === r.ok.nombre);
    if (ya >= 0) {
      avisarRevisores(`En ${dir} hay dos revisores del comité con name ${r.ok.nombre}: uso ${a.name} y no ${nombreDe(L[ya]!.archivo)}.`);
      L.splice(ya, 1);
    }
    L.push(cambio ? { ...r.ok, cambio } : r.ok);
  }
  return L;
}
/** Los de la persona en un entorno: en su carpeta personal de ese entorno. */
export async function cargarRevisoresUsuario(e: IdEntorno) {
  const casa = e === 'windows' ? '~' : (await detectar(e)).casa;
  const L = casa ? await leerCarpeta(unir(casa, ...CARPETA_REV.split('/')), 'usuario') : [];
  if (L) ponerLeidos(claveUsuario(e), L);
}
/** Vuelve a leer los de un proyecto (los de la persona en su entorno y los de su carpeta) o, sin proyecto, los de la persona en todos los entornos en uso. Nunca falla. */
export async function cargarRevisores(p?: Proyecto | null) {
  try {
    if (!p) await Promise.all(enUso().map(cargarRevisoresUsuario));
    else
      await Promise.all([
        cargarRevisoresUsuario(entProy(p)),
        leerCarpeta(unir(p.path, ...CARPETA_REV.split('/')), 'proyecto').then(L => L && ponerLeidos(claveProyecto(p.id), L))
      ]);
  } catch {}
}
