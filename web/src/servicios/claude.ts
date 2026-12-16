// Lanza claude con el programa configurado y registra el uso del plan que informa.
import { claudeExe } from '../dominio/estado.ts';
import { lanzarClaude, type Corrida } from '../puente/claude.ts';
import { setUsage } from './guardado.ts';

export const correr = (o: Omit<Corrida, 'exe' | 'alUso'>) => lanzarClaude({ exe: claudeExe(), alUso: setUsage, ...o });
