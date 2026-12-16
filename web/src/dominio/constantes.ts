// Listas y límites fijos del tablero, las consultas, el panel y el comité.

import type { TipoAccion } from './acciones.ts';
import type { Categoria, Columna, EstadoComite, EstadoTarea, Modelo, Nivel, Prioridad, Sector } from './tipos.ts';

export const COLS: [Columna, string][] = [
  ['porhacer', 'Por hacer'],
  ['trabajando', 'Trabajando'],
  ['revisar', 'Para revisar'],
  ['hecha', 'Hecho']
];
export const VACIO: Record<Columna, string> = {
  porhacer: 'Pedile trabajo al Orquestador en el chat.',
  trabajando: 'Nadie trabajando.',
  revisar: 'Nada que revisar ni preguntas para vos.',
  hecha: 'Todavía nada cerrado.'
};
export const MOD: Modelo[] = ['sonnet', 'opus', 'haiku', 'fable'];
export const CATS: Record<Categoria, string> = {
  prd: 'Producción o datos reales',
  datos: 'Borrar o modificar datos',
  credenciales: 'Credenciales, secretos o accesos',
  publicar: 'Push, merge, deploy o algo que sale de la máquina',
  alcance: 'Cambiar el alcance o el pedido',
  plata: 'Costos, compras o plata',
  tecnica: 'Decisión técnica de implementación',
  dato: 'Falta un dato o un criterio de la persona'
};
export const DEF_CRIT: Categoria[] = ['prd', 'datos', 'credenciales', 'publicar', 'alcance', 'plata'];
export const ROLES_PANEL: [rol: string, guia: string][] = [
  ['implementador', 'Pensá como quien lo tiene que implementar: qué es más simple, mantenible y coherente con el código que ya existe.'],
  ['revisor', 'Pensá como revisor de código: riesgos, bugs, casos borde, seguridad y convenciones del repo.'],
  ['abogado del diablo', 'Buscá a propósito por qué la opción más obvia podría estar mal y qué se está pasando por alto.']
];
export const NIVEL: Partial<Record<Nivel, string>> = { vos: 'Vos', chad: 'Orquestador', panel: 'Panel', gestos: 'HiveAgents' };
/**
 * Lo que el Orquestador no puede correr sin el OK. gh y az van enteros porque una regla de --disallowedTools le gana
 * a --allowedTools: no se puede abrir solo lo que lee. Para eso está la acción leer_externo.
 */
export const FUERA = [
  'git push *',
  'git push',
  // Con opciones antes: git -C <repo> push.
  'git -* push*',
  'gh *',
  'az *',
  'ssh *',
  'scp *',
  'docker push *',
  'npm publish *',
  'pnpm publish *',
  'kubectl *',
  // Lo mismo desde Windows, en un repo que está en WSL.
  'wsl* git push*',
  'wsl* git -* push*',
  'wsl* gh *',
  'wsl* az *'
].flatMap(c => [`Bash(${c})`, `PowerShell(${c})`]);
/** Se agregan si el Orquestador corre en WSL, o en Linux, que también puede ser WSL: lo mismo, con los programas de Windows. */
export const FUERA_WSL = [
  'git.exe push*',
  'git.exe -* push*',
  'gh.exe *',
  'az.cmd *',
  ...['powershell.exe', 'cmd.exe'].flatMap(p => ['git push*', 'git -* push*', 'gh *', 'az *'].map(c => `${p}* ${c}`))
].map(c => `Bash(${c})`);
export const ROT = { max: 150e3, pausa: 80e3, pausaMs: 30 * 60e3 };
export const OK_VENCE = 24 * 36e5;
export const ESTADOS: [EstadoTarea, string, string][] = [
  ['curso', 'Trabajando', 'on'],
  ['esperando', 'Esperando respuesta', 'al'],
  ['encola', 'Arrancando', 'wt'],
  ['revisar', 'Para revisar', ''],
  ['interrumpida', 'Interrumpidos', 'wt'],
  ['nueva', 'Sin arrancar', '']
];
export const EXT_VER = /\.(html?|pdf|md|txt|png|jpe?g|gif|svg|webp|docx?|xlsx?|pptx?|csv|json|log|drawio)$/i;
export const PRIO: Record<Prioridad, number> = { alta: 0, normal: 1, baja: 2 };
export const esPrio = (v: unknown): v is Prioridad => Object.hasOwn(PRIO, String(v));
export const VIG = { quieto: 20 * 60e3, rep: 7, largo: 60 * 60e3 };
export const MSURL = /microsoft|sharepoint|office|powerapps|dynamics|azure|live\.com|outlook/i;
export const SECTORES: Record<Sector, [nombre: string, foco: string]> = {
  seguridad: [
    'Seguridad',
    'secretos o credenciales en código o logs, inyección (SQL, comandos, XSS), validación de entradas, autenticación y permisos, datos sensibles expuestos, dependencias nuevas riesgosas'
  ],
  calidad: [
    'Calidad de código',
    'legibilidad, duplicación, nombres, manejo de errores, complejidad innecesaria, convenciones y estilo del repo, código muerto o de debug olvidado'
  ],
  funcional: [
    'Funcional',
    'que el cambio haga lo que pidió la tarea y nada más, casos borde, regresiones probables en lo que toca, nada a medio hacer'
  ],
  tests: ['Tests', 'si el cambio tiene o necesita tests y si los existentes quedarían rotos (sin correrlos)'],
  rendimiento: ['Rendimiento', 'consultas N+1, bucles costosos, carga innecesaria, fugas de memoria o recursos'],
  datos: ['Datos y migraciones', 'cambios de esquema, migraciones reversibles, pérdida de datos, compatibilidad con los datos existentes']
};
export const COM_DEF: Sector[] = ['seguridad', 'calidad', 'funcional'];
export const COM_RONDAS = 2;
export const COM_TXT: Record<EstadoComite, string> = {
  revisando: 'revisando',
  aprobado: 'aprobado',
  cambios: 'pidió cambios',
  rechazado: 'rechazado',
  'sin cambios': 'sin cambios',
  cortado: 'cortado'
};
export const RAMA_BASE = /^(main|master|develop|dev|trunk|qas|qa|release)$/i;
export const AUTO_OK = new Set<TipoAccion>(['responder', 'permiso', 'a_la_persona', 'mensaje', 'decision', 'hecha', 'leer_externo']);
/** Un plan que solo tiene estas se ejecuta aunque la persona haya pedido confirmar los planes: no cambian nada. */
export const DIRECTAS = new Set<TipoAccion>(['ephemeral', 'leer_ephemeral', 'leer_externo', 'pedir_ok']);
export const RE_FUERA =
  /\b(git\b[\s\S]*?\spush|gh|az|ssh|scp|sftp|rsync|docker\s+(push|login)|npm\s+publish|pnpm\s+publish|kubectl|curl|wget|Invoke-WebRequest|Invoke-RestMethod|iwr|irm|sqlcmd|mysql|psql|mongosh)\b/i;
