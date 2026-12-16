// Lectura de artifacts de claude.ai con la sesión de la persona.
import { emitir } from '../base/bus.ts';
import { chatSis, feed } from '../dominio/chat.ts';
import { distroEn, entDe, entGeneral, rutaPara } from '../dominio/entornos.ts';
import { S, claudeExe } from '../dominio/estado.ts';
import { entregar, tarea } from '../dominio/tareas.ts';
import type { IdEntorno, Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { guardar } from './guardado.ts';

/** Lo lee con el claude del entorno y devuelve la ruta como se la ve desde ahí. */
async function leerArtifact(link: unknown, ent: IdEntorno) {
  const distro = distroEn(ent),
    r = await D.artifact.leer(String(link || '').trim(), claudeExe(), distro);
  (S.artLeidos || (S.artLeidos = [])).push({ link: String(link), path: r, t: Date.now() });
  if (S.artLeidos.length > 15) S.artLeidos.shift();
  return rutaPara(distro, r);
}
export async function leerArtifacts(t: Tarea, pedidos: unknown[]) {
  const links = pedidos.map(String).filter(Boolean).slice(0, 6);
  const ok: [link: string, ruta: string][] = [],
    mal: [link: string, error: string][] = [];
  for (const l of links) {
    try {
      ok.push([l, await leerArtifact(l, entDe(t))]);
    } catch (e) {
      mal.push([l, (e as Error).message]);
    }
  }
  const NL = String.fromCharCode(10);
  const msg =
    (ok.length
      ? 'Ya tenés los artifacts como archivo HTML completo (leelos con Read):' + NL + ok.map(([l, p]) => '- ' + l + ' → ' + p).join(NL)
      : '') +
    (mal.length ? (ok.length ? NL + NL : '') + 'No pude leer:' + NL + mal.map(([l, e]) => '- ' + l + ': ' + e).join(NL) : '') +
    NL +
    NL +
    'Seguí con la tarea.';
  if (!tarea(t.id) || t.estado === 'hecha') return;
  feed(t, mal.length ? 'al' : 'ok', ok.length + ' artifact(s) leídos' + (mal.length ? ', ' + mal.length + ' con error' : ''));
  entregar(t, msg);
  guardar();
  emitir('todo');
  emitir('planificar');
}
export async function artifactParaChad(link: unknown) {
  try {
    const p = await leerArtifact(link, entGeneral());
    const txt = `(HiveAgents) El artifact ${link} quedó guardado en ${p}. Leelo y seguí con lo que te pidió la persona.`;
    emitir('alOrquestador', txt);
  } catch (e) {
    chatSis('No pude leer el artifact ' + link + ': ' + (e as Error).message);
    emitir('todo');
  }
}
