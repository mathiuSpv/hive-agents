// Lectura y escritura del estado (~/.gestos/state.json) y de los registros de cada tarea (~/.gestos/logs/<id>.jsonl).
import { DIR } from '../base/constantes.ts';
import { deAUna } from '../base/fila.ts';
import { D } from './escritorio.ts';

const ESTADO = `${DIR}/state.json`;

/** Sin archivo no hay datos ni error. Si el archivo no se puede leer, deja una copia .bak y lo avisa. */
export async function leerEstado(): Promise<{ datos?: unknown; ilegible?: boolean }> {
  try {
    return { datos: JSON.parse(await D.fs.readFile(ESTADO, 'utf8')) };
  } catch (e) {
    if (String((e as Error).message).startsWith('ENOENT')) return {};
    await D.fs.copyFile(ESTADO, `${ESTADO}.bak-${Date.now()}`).catch(() => {});
    return { ilegible: true };
  }
}
let ultimo: object = {};
// De a uno por vez: dos juntos escribirían sobre el mismo temporal.
const escribir = deAUna(async () => {
  const s = JSON.stringify(ultimo, (k, v) => (k.startsWith('_') ? undefined : v), 1);
  await D.fs.writeFile(`${ESTADO}.tmp`, s, 'utf8');
  await D.fs.rename(`${ESTADO}.tmp`, ESTADO);
});
/** Escribe a un temporal y lo renombra. No guarda los campos que empiezan con "_". */
export function escribirEstado(estado: object) {
  ultimo = estado;
  return escribir();
}

const pendientes = new Map<string, string>();
/** Junta la línea para el próximo volcado: escribir una por una trabaría la salida de claude. */
export function anotarLinea(nombre: string, linea: string) {
  pendientes.set(nombre, (pendientes.get(nombre) || '') + linea + '\n');
}
export const volcarRegistros = deAUna(async () => {
  for (const [n, s] of [...pendientes]) {
    pendientes.delete(n);
    await D.fs.appendFile(`${DIR}/logs/${n}.jsonl`, s, 'utf8').catch(() => {});
  }
});
export const leerRegistro = (nombre: string) => D.fs.readFile(`${DIR}/logs/${nombre}.jsonl`, 'utf8');
