// Comité de aprobación: revisa los cambios de una tarea terminada antes de que le llegue a la persona.
import { claveCarpeta, distroDe, relativa, rutaLocal, unir, type Lugar } from '../base/rutas.ts';
import { lista } from '../base/texto.ts';
import { emitir } from '../base/bus.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { MOD } from '../dominio/constantes.ts';
import { lugarDe } from '../dominio/entornos.ts';
import { S } from '../dominio/estado.ts';
import { comElegidos, comMax, comRondas, comSecs } from '../dominio/limites.ts';
import { promptCom } from '../dominio/prompts.ts';
import { FABRICA, cambiadosDesde, delProyecto, nomRevisor, revisorDe, type Revisor } from '../dominio/revisores.ts';
import { docIdx } from '../dominio/indice.ts';
import { agente, encolar, hijos, proy } from '../dominio/tareas.ts';
import { D } from '../puente/escritorio.ts';
import { esRepo, git, gitOk } from '../puente/git.ts';
import { avisar } from './avisos.ts';
import { guardar } from './guardado.ts';
import { revisar } from './lectura.ts';
import { avisarRevisores, cargarRevisores } from './revisores.ts';
import { tocados } from './tocados.ts';
import type { Comite, Tarea, VotoComite } from '../dominio/tipos.ts';

const SEVERIDADES = ['alta', 'media', 'baja'] as const;

export function revisarOChad(t: Tarea) {
  if (S.config.autoChad === false || (t.revAuto || 0) >= 3) {
    avisar(`Terminó su turno: ${t.titulo}`);
    return;
  }
  t.porChad = true;
  setTimeout(() => emitir('triar'), 50);
}
/** Más repos con cambios que estos se dejan sin revisar: cada uno suma una ronda de revisores. */
const MAX_REPOS = 4;
/** El repo visto desde la carpeta del proyecto. */
const nomRepo = (r: Lugar, base: Lugar) => relativa(r.ruta, base.ruta);
/** Si el repo tiene cambios sin commitear o commits desde que se creó la tarea. */
async function conCambios(lugar: Lugar, t: Tarea) {
  if ((await gitOk(lugar, ['status', '--porcelain'])).trim()) return true;
  // En un repo sin commits, log falla.
  const log = await git(lugar, ['log', '--oneline', `--since=${new Date(t.creada || 0).toISOString()}`]);
  return !!log.out.trim();
}
/** Los repos de una carpeta que no es repo: los que tiene adentro y los que tocó la tarea o su equipo (sus worktrees, por ejemplo). */
async function reposDentro(lugar: Lugar, t: Tarea) {
  let hijas: string[] = [],
    tocadas: string[] = [];
  try {
    hijas = (await D.fs.readdir(lugar.ruta)).filter(e => e.isDirectory && !e.name.startsWith('.')).map(e => unir(lugar.ruta, e.name));
  } catch {}
  try {
    const T = [t, ...hijos(t)];
    await D.idx.sync(T.map(docIdx));
    for (const x of T) tocadas.push(...((await D.idx.dirs(x.id)) || []));
  } catch {}
  // Las rutas de Linux que anotó un agente en WSL llegan como \home\...: en Windows no existen.
  tocadas = tocadas.filter(r => !/^\\(?!\\)/.test(r));
  const tops = await Promise.all(
    [...new Set([...tocadas, ...hijas])].slice(0, 40).map(async ruta => {
      const r = await git({ ruta, distro: lugar.distro }, ['rev-parse', '--show-toplevel'], { timeout: 15000 }).catch(() => null);
      return r?.code === 0 && r.out.trim() ? rutaLocal(r.out.trim(), distroDe(ruta) || lugar.distro) : null;
    })
  );
  const repos = new Map<string, Lugar>();
  for (const top of tops) if (top && !repos.has(claveCarpeta(top))) repos.set(claveCarpeta(top), { ruta: top, distro: lugar.distro });
  return [...repos.values()];
}
/** Dónde revisa el comité, o por qué no hay nada para revisar. Si git falla no se sabe: el comité revisa igual y queda anotado. */
async function aRevisar(lugar: Lugar, t: Tarea): Promise<{ nada?: string; lugares: Lugar[] }> {
  try {
    if (await esRepo(lugar)) return (await conCambios(lugar, t)) ? { lugares: [lugar] } : { nada: 'no hay cambios de archivos para revisar.', lugares: [] };
    const repos = await reposDentro(lugar, t);
    if (!repos.length) return { nada: 'la carpeta no es un repo de git, no hay con qué comparar.', lugares: [] };
    // Un repo que no se pudo mirar se revisa igual: nunca "sin cambios" a ciegas.
    const L = (await Promise.all(repos.map(r => conCambios(r, t).catch(() => true)))).flatMap((c, i) => (c ? [repos[i]!] : []));
    if (!L.length) return { nada: `ningún repo de la carpeta tiene cambios (${repos.map(r => nomRepo(r, lugar)).join(', ')}).`, lugares: [] };
    const fuera = L.slice(MAX_REPOS).map(r => nomRepo(r, lugar));
    feed(
      t,
      fuera.length ? 'al' : 'wt',
      `🐝 La carpeta no es un repo de git: el comité revisa ${L.slice(0, MAX_REPOS)
        .map(r => nomRepo(r, lugar))
        .join(', ')}.${fuera.length ? ` Quedan sin revisar: ${fuera.join(', ')}.` : ''}`
    );
    return { lugares: L.slice(0, MAX_REPOS) };
  } catch (e) {
    feed(t, 'al', `🐝 No pude revisar git: ${(e as Error).message}. El comité revisa igual.`);
    return { lugares: [lugar] };
  }
}
/** Junta los votos de un sector en varios repos: rechaza si alguno rechaza y los hallazgos dicen de qué repo son. */
function unirVotos(V: VotoComite[], repos: string[]): VotoComite {
  if (!repos.length) return V[0]!;
  const no = V.filter(v => v.aprueba === false),
    peor = SEVERIDADES.find(s => (no.length ? no : V).some(v => v.severidad === s)) || 'media';
  return {
    sector: V[0]!.sector,
    modelo: V[0]!.modelo,
    aprueba: no.length ? false : V.every(v => v.aprueba === true) ? true : null,
    severidad: peor,
    hallazgos: V.flatMap((v, i) => v.hallazgos.map(h => `[${repos[i]}] ${h}`)).slice(0, 8)
  };
}
function aRevision(t: Tarea, rechazo = false) {
  t.estado = 'revisar';
  t.act = Date.now();
  if (rechazo) {
    const V = (t.comite?.votos || []).filter(v => v.aprueba === false);
    avisar('Comité rechazó: ' + t.titulo);
    chatSis(
      `🐝 El comité de aprobación sigue rechazando el trabajo de **${agente(t)}** ("${t.titulo}") después de ${t.comite?.ronda} rondas. Revisalo vos:\n${V.map(v => '- **' + nomRevisor(v.sector, proy(t.proyectoId)) + '**: ' + v.hallazgos.join('; ')).join('\n')}`,
      { tareaId: t.id }
    );
  } else revisarOChad(t);
}
export async function comite(t: Tarea) {
  const p = proy(t.proyectoId),
    lugar = lugarDe(t),
    ronda = (t.comite?.ronda || 0) + 1;
  t.estado = 'esperando';
  const c: Comite = { estado: 'revisando', ronda, votos: [] };
  t.comite = c;
  const vigente = () => S.tareas.includes(t) && t.estado === 'esperando' && t.comite?.estado === 'revisando' && t.comite.ronda === ronda;
  // Se leen en cada revisión: lo que la persona cambió en los .md vale para las tareas creadas después, sin reiniciar. Lo que cambió
  // después de crearse esta tarea no la revisa: pudo cambiarlo la tarea misma.
  await cargarRevisores(p);
  if (!vigente()) return;
  const desde = t.creada,
    cambiados = cambiadosDesde(p, desde),
    elegidos = comElegidos(p, desde),
    fuera = elegidos.slice(comMax());
  let R = comSecs(p, desde).flatMap(k => revisorDe(k, p, desde) || []);
  if (cambiados.length)
    avisarRevisores(
      `Estos revisores del comité cambiaron después de que se creó la tarea "${t.titulo}", así que no cuentan para ella (valen para las tareas nuevas):\n${cambiados.map(x => '- ' + x.archivo).join('\n')}`
    );
  if (!R.length) {
    R = FABRICA.filter(r => r.defecto);
    avisarRevisores(`Con los archivos de revisores y lo elegido en Ajustes, el comité de ${p.nombre} se quedaba sin revisores: revisan los de fábrica (${R.map(r => r.titulo).join(', ')}).`);
  }
  const P = delProyecto(p, desde),
    deP = [P.reemplaza.length && 'reemplaza ' + P.reemplaza.join(', '), P.quita.length && 'saca ' + P.quita.join(', '), P.suma.length && 'suma ' + P.suma.join(', ')].filter(Boolean);
  feed(
    t,
    'wt',
    `🐝 El comité de aprobación revisa (${R.map(r => r.titulo).join(', ')}).${fuera.length ? ` Quedan fuera por el máximo de ${comMax()} revisores: ${fuera.map(k => nomRevisor(k, p)).join(', ')}.` : ''}${deP.length ? ` La carpeta del proyecto ${deP.join('; ')}.` : ''}`
  );
  guardar();
  emitir('todo');
  const { nada, lugares } = await aRevisar(lugar, t);
  if (nada) {
    if (!vigente()) return;
    c.estado = 'sin cambios';
    feed(t, 'ok', '🐝 Comité: ' + nada);
    aRevision(t);
    guardar();
    emitir('todo');
    return;
  }
  const mod = S.config.comiteMod && MOD.includes(S.config.comiteMod) ? S.config.comiteMod : 'sonnet';
  const tocaron = t.flujo ? [...(await tocados(t))] : [];
  if (!vigente()) return;
  const repos = lugares.length > 1 || lugares[0] !== lugar ? lugares.map(l => nomRepo(l, lugar)) : [];
  const V = await Promise.all(
    R.map(async (r: Revisor) =>
      unirVotos(
        await Promise.all(
          lugares.map((l, i) =>
            revisar(l, r.modelo || mod, promptCom(t, p, r, repos[i], tocaron)).then((v): VotoComite => ({
              sector: r.nombre,
              modelo: r.modelo || mod,
              aprueba: v?.aprueba === true ? true : v?.aprueba === false ? false : null,
              severidad: SEVERIDADES.find(s => s === v?.severidad) || 'media',
              hallazgos: lista(v?.hallazgos).map(String).slice(0, 8)
            }))
          )
        ),
        repos
      )
    )
  );
  if (!vigente()) return;
  c.votos = V;
  const malos = V.filter(v => v.aprueba === false && v.severidad !== 'baja');
  const res = V.map(v => `${nomRevisor(v.sector, p)}: ${v.aprueba === true ? '✅' : v.aprueba === false ? '❌' : '— se abstuvo'}`).join(' · ');
  if (!malos.length) {
    c.estado = 'aprobado';
    feed(t, 'ok', '🐝 Comité aprobado. ' + res);
    aRevision(t);
  } else if (ronda < comRondas()) {
    c.estado = 'cambios';
    feed(t, 'al', '🐝 El comité pidió cambios. ' + res);
    encolar(
      t,
      `(Mensaje automático de HiveAgents.) El comité de aprobación pidió cambios antes de pasarle tu trabajo a la persona. Corregí esto y, al terminar, resumí qué cambiaste:\n${malos.map(v => '- [' + nomRevisor(v.sector, p) + ', ' + v.severidad + '] ' + v.hallazgos.join('; ')).join('\n')}`
    );
  } else {
    c.estado = 'rechazado';
    feed(t, 'al', '🐝 El comité sigue rechazando. ' + res);
    aRevision(t, true);
  }
  guardar();
  emitir('todo');
  emitir('planificar');
}
