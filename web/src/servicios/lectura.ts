// Turnos sueltos de claude que solo leen el repo: votos del panel y veredictos del comité.
import { isRes } from '../base/eventos.ts';
import type { Lugar } from '../base/rutas.ts';
import { bloques } from '../dominio/bloques.ts';
import type { Modelo } from '../dominio/tipos.ts';
import { argsLectura } from '../puente/claude.ts';
import { correr } from './claude.ts';

/** Comandos que el comité puede correr para mirar los cambios. */
const REVISA = ['Bash(git diff*)', 'Bash(git status*)', 'Bash(git log*)', 'Bash(git show*)'];
export const revisar = async (lugar: Lugar, modelo: Modelo, prompt: string) =>
  bloques(await preguntar(lugar, argsLectura(modelo, 'Read,Glob,Grep,Bash', REVISA), prompt), 'veredicto')[0] || null;
export const votar = async (lugar: Lugar, modelo: Modelo, prompt: string) =>
  bloques(await preguntar(lugar, argsLectura(modelo, 'Read,Glob,Grep'), prompt), 'voto')[0] || null;
/** El texto final del turno, o '' si falló. */
function preguntar(lugar: Lugar, a: string[], prompt: string) {
  return new Promise<string>(res => {
    let fin = '';
    try {
      correr({
        lugar,
        a,
        prompt,
        onEvent: o => {
          if (isRes(o) && !o.is_error) fin = o.result ?? '';
        },
        onFin: () => res(fin)
      });
    } catch {
      res('');
    }
  });
}
