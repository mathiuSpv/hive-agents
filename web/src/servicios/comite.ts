// Comité de aprobación: revisa los cambios de una tarea terminada antes de que le llegue a la persona.
import type { Lugar } from '../base/rutas.ts';
import { lista } from '../base/texto.ts';
import { emitir } from '../base/bus.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { COM_RONDAS, MOD, SECTORES } from '../dominio/constantes.ts';
import { lugarDe } from '../dominio/entornos.ts';
import { S } from '../dominio/estado.ts';
import { comSecs } from '../dominio/limites.ts';
import { promptCom } from '../dominio/prompts.ts';
import { agente, encolar, proy } from '../dominio/tareas.ts';
import { esRepo, git, gitOk } from '../puente/git.ts';
import { avisar } from './avisos.ts';
import { guardar } from './guardado.ts';
import { revisar } from './lectura.ts';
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
/** Por qué no hay nada para revisar, o ''. Si git falla no se sabe: el comité revisa igual y queda anotado. */
async function sinCambios(lugar: Lugar, t: Tarea) {
  try {
    if (!(await esRepo(lugar))) return 'la carpeta no es un repo de git, no hay con qué comparar.';
    if ((await gitOk(lugar, ['status', '--porcelain'])).trim()) return '';
    // En un repo sin commits, log falla.
    const log = await git(lugar, ['log', '--oneline', `--since=${new Date(t.creada || 0).toISOString()}`]);
    return log.out.trim() ? '' : 'no hay cambios de archivos para revisar.';
  } catch (e) {
    feed(t, 'al', `🐝 No pude revisar git: ${(e as Error).message}. El comité revisa igual.`);
    return '';
  }
}
function aRevision(t: Tarea, rechazo = false) {
  t.estado = 'revisar';
  t.act = Date.now();
  if (rechazo) {
    const V = (t.comite?.votos || []).filter(v => v.aprueba === false);
    avisar('Comité rechazó: ' + t.titulo);
    chatSis(
      `🐝 El comité de aprobación sigue rechazando el trabajo de **${agente(t)}** ("${t.titulo}") después de ${t.comite?.ronda} rondas. Revisalo vos:\n${V.map(v => '- **' + SECTORES[v.sector][0] + '**: ' + v.hallazgos.join('; ')).join('\n')}`,
      { tareaId: t.id }
    );
  } else revisarOChad(t);
}
export async function comite(t: Tarea) {
  const p = proy(t.proyectoId),
    lugar = lugarDe(t),
    secs = comSecs(),
    ronda = (t.comite?.ronda || 0) + 1;
  t.estado = 'esperando';
  const c: Comite = { estado: 'revisando', ronda, votos: [] };
  t.comite = c;
  feed(t, 'wt', `🐝 El comité de aprobación revisa (${secs.map(k => SECTORES[k][0]).join(', ')}).`);
  guardar();
  emitir('todo');
  const vigente = () => S.tareas.includes(t) && t.estado === 'esperando' && t.comite?.estado === 'revisando' && t.comite.ronda === ronda;
  const nada = await sinCambios(lugar, t);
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
  const V = await Promise.all(
    secs.map(k =>
      revisar(lugar, mod, promptCom(t, p, k)).then((v): VotoComite => ({
        sector: k,
        modelo: mod,
        aprueba: v?.aprueba === true ? true : v?.aprueba === false ? false : null,
        severidad: SEVERIDADES.find(s => s === v?.severidad) || 'media',
        hallazgos: lista(v?.hallazgos).map(String).slice(0, 8)
      }))
    )
  );
  if (!vigente()) return;
  c.votos = V;
  const malos = V.filter(v => v.aprueba === false && v.severidad !== 'baja');
  const res = V.map(v => `${SECTORES[v.sector][0]}: ${v.aprueba === true ? '✅' : v.aprueba === false ? '❌' : '— se abstuvo'}`).join(' · ');
  if (!malos.length) {
    c.estado = 'aprobado';
    feed(t, 'ok', '🐝 Comité aprobado. ' + res);
    aRevision(t);
  } else if (ronda < COM_RONDAS) {
    c.estado = 'cambios';
    feed(t, 'al', '🐝 El comité pidió cambios. ' + res);
    encolar(
      t,
      `(Mensaje automático de HiveAgents.) El comité de aprobación pidió cambios antes de pasarle tu trabajo a la persona. Corregí esto y, al terminar, resumí qué cambiaste:\n${malos.map(v => '- [' + SECTORES[v.sector][0] + ', ' + v.severidad + '] ' + v.hallazgos.join('; ')).join('\n')}`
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
