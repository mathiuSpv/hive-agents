// Abre la sesión de un agente en una terminal, para seguirla a mano.
import { entDe, lugarDe, rutaPara } from '../dominio/entornos.ts';
import { claudeExe, procs } from '../dominio/estado.ts';
import type { Tarea } from '../dominio/tipos.ts';
import { liberarSesion } from '../puente/claude.ts';
import { D } from '../puente/escritorio.ts';
import { avisarFaltantes } from './entornos.ts';

/** Devuelve por qué no se pudo, o ''. */
export async function abrirTerminal(t: Tarea) {
  if (!t.sesion) return 'La tarea todavía no arrancó.';
  if (procs.has(t.id)) return 'Está trabajando: abrila cuando termine el turno.';
  await liberarSesion(t.sesion);
  const { ruta, distro } = lugarDe(t);
  try {
    await D.entorno.terminal(claudeExe(), ['--resume', t.sesion], rutaPara(distro, ruta), distro);
    return '';
  } catch (e) {
    avisarFaltantes(entDe(t));
    return 'No pude abrir la terminal: ' + (e as Error).message;
  }
}
