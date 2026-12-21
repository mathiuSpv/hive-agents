// Detección de claude y git en este sistema y en las distros de WSL, y qué entorno le toca a cada proyecto.
import { emitir } from '../base/bus.ts';
import { distroDe } from '../base/rutas.ts';
import { chatSis } from '../dominio/chat.ts';
import { detectados, distroEn, distros, enDistro, entDe, entProy, leerEnt, nomEnt, type Detectado } from '../dominio/entornos.ts';
import { S, home, ponerClaudeWin } from '../dominio/estado.ts';
import { yaLlego } from '../dominio/tareas.ts';
import type { IdEntorno, Proyecto, Tarea } from '../dominio/tipos.ts';
import { archivoSesion, largoSesion, llegoASesion } from '../puente/claude.ts';
import { D } from '../puente/escritorio.ts';
import { guardar } from './guardado.ts';
import { agenteAlArrancar, avisarRoles, cargarRolesEn, cargarRolesProyecto, cargarRolesUsuario, olvidarLecturasRoles, olvidarPlugins, type Casa } from './roles.ts';

const mirando = new Map<IdEntorno, Promise<Detectado>>();
/** Lo que hay en el entorno. Lo ya visto no se vuelve a mirar, salvo que faltara algo (pudieron instalarlo) o se lo pida. */
export function detectar(e: IdEntorno, deNuevo = false): Promise<Detectado> {
  const ya = detectados.get(e);
  if (ya?.claude && ya.git && !deNuevo) return Promise.resolve(ya);
  let p = mirando.get(e);
  if (!p) {
    p = mirar(e).finally(() => mirando.delete(e));
    mirando.set(e, p);
  }
  return p;
}
async function mirar(e: IdEntorno): Promise<Detectado> {
  let d: Detectado;
  try {
    d = await D.entorno.detectar(distroEn(e));
  } catch (x) {
    d = { claude: '', git: '', home: '', casa: '', falla: (x as Error).message };
  }
  detectados.set(e, d);
  if (e === 'windows') ponerClaudeWin(d.claude);
  return d;
}
/** Si hay con qué correr claude en Windows. Si no se pudo mirar, se supone que sí: es como trabajó siempre. */
async function hayEnWindows() {
  if (S.config.claude) return true;
  const d = await detectar('windows');
  return !!d.claude || !!d.falla;
}
/** El entorno para una carpeta: el de la distro donde está, o Windows; si ahí no hay claude, donde haya. */
export async function entornoPara(ruta: string): Promise<IdEntorno> {
  const d = distroDe(ruta),
    suyo = d ? leerEnt(d) || enDistro(d) : 'windows';
  if (d) return (await detectar(suyo)).claude || detectados.get(suyo)?.falla || !(await hayEnWindows()) ? suyo : 'windows';
  if (await hayEnWindows()) return 'windows';
  for (const x of distros) if ((await detectar(enDistro(x))).claude) return enDistro(x);
  return 'windows';
}
const avisados = new Set<string>();
/** Le avisa a la persona, una vez por sesión, si en el entorno no hay claude o git. */
export async function avisarFaltantes(e: IdEntorno) {
  const d = await detectar(e),
    nom = nomEnt(e);
  const falta = d.falla
    ? e === 'windows'
      ? ''
      : `No pude usar ${nom}: ${d.falla}`
    : [
        !d.claude && !(e === 'windows' && S.config.claude) && `No encontré Claude Code en ${nom}: los agentes de ahí no van a arrancar hasta que lo instales.`,
        !d.git && `No encontré git en ${nom}: sin git no hay worktrees, el comité no puede ver los cambios y al cerrar no se revisa si falta commit, push o PR. Instalalo ahí.`
      ]
        .filter(Boolean)
        .join('\n');
  if (!falta || avisados.has(falta)) return;
  avisados.add(falta);
  chatSis('⚠️ ' + falta);
  emitir('todo');
}
/** Si nadie eligió el entorno general y en Windows no hay claude, usa la primera distro que tenga. */
export async function elegirGeneral() {
  if (S.config.entorno || (await hayEnWindows())) return;
  const e = await entornoPara(home);
  if (e === 'windows') return;
  S.config.entorno = e;
  chatSis(`No encontré Claude Code en Windows: el Orquestador usa el de **${nomEnt(e)}**. Lo podés cambiar en Ajustes → Avanzado.`);
}
/** Al arrancar: qué hay en Windows, el entorno general si ahí no hay claude, y el de los proyectos que no tienen. */
export async function prepararEntornos() {
  distros.splice(0, Infinity, ...(await D.entorno.distros().catch(() => [])));
  detectados.clear();
  avisados.clear();
  olvidarLecturasRoles();
  const enWin = await hayEnWindows();
  await detectar('windows');
  if (distros.length && ((!S.config.entorno && !enWin) || S.proyectos.some(p => !p.entorno && distroDe(p.path)))) emitir('mensaje', 'Busco Claude Code en WSL…');
  await elegirGeneral();
  const aWsl: Proyecto[] = [];
  for (const p of S.proyectos) {
    if (p.entorno) continue;
    const e = await entornoPara(p.path);
    // Si la distro no contestó no se sabe: se vuelve a probar en el próximo arranque.
    if (e !== 'windows' && detectados.get(e)?.falla) continue;
    p.entorno = e;
    if (e !== 'windows') aWsl.push(p);
  }
  if (!aWsl.length) return;
  await ubicarSesiones(aWsl);
  chatSis(
    `Desde ahora estos proyectos usan el Claude Code y el git de su distro:\n${aWsl.map(p => `- **${p.nombre}**: ${nomEnt(p.entorno!)}`).join('\n')}\n\nLo podés cambiar en Ajustes → Avanzado.`
  );
}
/** Las tareas que ya habían arrancado con el claude de Windows siguen ahí: su sesión no está en WSL. */
async function ubicarSesiones(P: Proyecto[]) {
  const T = S.tareas.filter(t => t.sesion && !t.entorno && t.estado !== 'hecha' && P.some(p => p.id === t.proyectoId));
  for (const t of T) if (await archivoSesion('~', t.sesion!).catch(() => '')) t.entorno = 'windows';
}
/** La carpeta personal del entorno de la tarea, donde está su sesión. Falla si no se pudo mirar. */
async function casaDeSesion(t: Tarea) {
  const e = t.entorno || entDe(t);
  if (e === 'windows') return '~';
  const d = await detectar(e);
  if (!d.casa) throw new Error(d.falla || `no encontré la carpeta personal de ${nomEnt(e)}`);
  return d.casa;
}
/** Dónde termina ahora la sesión de la tarea. */
export const finDeSesion = async (t: Tarea) => (t.sesion ? largoSesion(await casaDeSesion(t), t.sesion) : 0);
/** Busca en la sesión de claude lo que se mandó antes de un corte. Si ya había llegado, no se manda de nuevo. Devuelve por qué no pudo mirar: queda en duda. */
export async function resolverDudoso(t: Tarea): Promise<string> {
  const x = t.dudoso;
  if (!x?.buscar) return '';
  let llego: boolean;
  try {
    llego = await llegoASesion(await casaDeSesion(t), x.buscar);
  } catch (e) {
    // Una que nunca llegó a trabajar y ahora va a otro entorno empieza ahí de cero: no hace falta el de antes, que quizás ya no está.
    if (!x.nueva || t.dudoso !== x || entDe(t) === (t.entorno || entDe(t))) return (e as Error).message;
    llego = false;
  }
  // Mientras miraba pudieron reemplazar el mensaje, o resolverlo otro.
  if (t.dudoso !== x) return t.dudoso ? resolverDudoso(t) : '';
  delete t.dudoso;
  if (llego) yaLlego(t, x);
  guardar();
  emitir('todo');
  return '';
}
/** Cómo leer los roles de ese entorno: su carpeta personal, si se pudo mirar. */
async function casaPara(e: IdEntorno): Promise<Casa> {
  if (e === 'windows') return { e, leer: '~', ruta: home };
  const casa = (await detectar(e)).casa;
  return { e, leer: casa, ruta: casa };
}
/** Los roles de ese entorno: los agentes de la persona, los de cada proyecto que trabaja ahí y los de sus plugins activos. Nunca falla. */
export async function cargarRoles(e: IdEntorno) {
  try {
    await cargarRolesEn(await casaPara(e));
  } catch (x) {
    avisarRoles(`No pude leer los roles de ${nomEnt(e)}: ${(x as Error).message}`);
  }
}
/** Los de un proyecto y los de la persona en su entorno, antes de crearle una tarea: pudieron sumar agentes desde que arrancó la app. Nunca falla. */
export async function cargarRolesDe(p: Proyecto) {
  try {
    const c = await casaPara(entProy(p));
    olvidarPlugins();
    // Primero lo de la persona: los choques del proyecto se avisan con eso al día.
    await cargarRolesUsuario(c);
    await cargarRolesProyecto(c, p);
  } catch {}
}
/** El agente con el que arranca la tarea, si Claude Code lo va a encontrar donde trabaja; si no, null (general). */
export async function agenteDe(t: Tarea, p: Proyecto, e: IdEntorno) {
  try {
    return await agenteAlArrancar(await casaPara(e), t, p);
  } catch {
    return null;
  }
}
/** Los entornos en uso: el general y los de los proyectos. */
export const enUso = () => [...new Set<IdEntorno>(['windows', ...(S.config.entorno ? [S.config.entorno] : []), ...S.proyectos.flatMap(p => p.entorno || [])])];
