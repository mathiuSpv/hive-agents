// Lanza claude en el entorno que corresponde y registra el uso del plan que informa.
import type { Lugar } from '../base/rutas.ts';
import { rutaPara } from '../dominio/entornos.ts';
import { claudeExe } from '../dominio/estado.ts';
import { lanzarClaude, type Corrida } from '../puente/claude.ts';
import { setUsage } from './guardado.ts';

/** En WSL alcanza con pedir "claude": la app sabe dónde está en cada distro. */
export const correr = ({ lugar: { ruta, distro }, ...o }: Omit<Corrida, 'exe' | 'alUso' | 'cwd' | 'distro'> & { lugar: Lugar }) =>
  lanzarClaude({ ...(distro ? { exe: 'claude', cwd: rutaPara(distro, ruta), distro } : { exe: claudeExe(), cwd: ruta }), alUso: setUsage, ...o });
