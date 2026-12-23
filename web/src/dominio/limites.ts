// Qué se puede hacer según el uso del plan: prioridades que se frenan, comité y panel.
import { COM_MAX, COM_RONDAS, MOD } from './constantes.ts';
import { S } from './estado.ts';
import { revisoresDe, type Leido } from './revisores.ts';
import type { Escalacion, Modelo, Proyecto, Sector, Tarea } from './tipos.ts';

/** Fracción usada de la ventana del plan más cargada (5 horas o 7 días). */
const usoMax = () => Math.max(vigente(S.uso?.h5, S.uso?.r5), vigente(S.uso?.d7, S.uso?.r7));
/** El dato solo se renueva cuando corre un claude: si la ventana ya se reinició, lo que decía antes no cuenta. */
const vigente = (v?: number, reinicio?: number | null) => (reinicio && reinicio <= Date.now() ? 0 : v || 0);
/** Lo que se repite solo no arranca otra vuelta desde este uso del plan, tenga la prioridad que tenga. */
const USO_FRENO = 0.75;
export const frenoUso = () => usoMax() >= USO_FRENO;

/** Prioridad más baja que puede arrancar con el uso actual (0 alta, 1 normal, 2 baja). */
export function topePrio() {
  const u = usoMax();
  return u >= 0.9 ? 0 : u >= 0.75 ? 1 : 2;
}
/** Un número de Ajustes dentro de sus límites; si no hay o no es número, el de siempre. */
const entre = (v: unknown, def: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : def);
export const comRondas = () => entre(S.config.comiteRondas, COM_RONDAS, 1, 5);
export const comMax = () => entre(S.config.comiteMax, COM_MAX, 1, 12);
/**
 * Los revisores que tocan, en orden y sin el máximo: los elegidos en Ajustes que existen (o los marcados por defecto si no eligió ninguno)
 * y, en un proyecto, los suyos marcados por defecto. propios: los del proyecto que valen para esta revisión.
 */
export function comElegidos(p?: Proyecto | null, propios?: Leido[]): Sector[] {
  const R = revisoresDe(p, propios),
    hay = new Set(R.map(r => r.nombre)),
    def = R.filter(r => r.defecto).map(r => r.nombre);
  const v = (S.config.comiteSec || def).filter(k => hay.has(k));
  return [...new Set([...(v.length ? v : def), ...R.filter(r => r.defecto && r.capa === 'proyecto').map(r => r.nombre)])];
}
export const comSecs = (p?: Proyecto | null, propios?: Leido[]) => comElegidos(p, propios).slice(0, comMax());
export function usaComite(t: Tarea) {
  if (S.config.comite === false || t.jefeId || t.sinComite) return false;
  return usoMax() < (S.config.panelTope ?? 75) / 100;
}
export function usaPanel(x: Escalacion) {
  if (S.config.panel === false || x.tipo !== 'consulta' || x.critica || x.votos || x.categoria !== 'tecnica') return false;
  return usoMax() < (S.config.panelTope ?? 75) / 100;
}
export const panelMods = (): Modelo[] => {
  const m = String(S.config.panelMods || 'opus,sonnet,opus')
    .split(',')
    .map(s => s.trim())
    .filter((s): s is Modelo => MOD.includes(s as Modelo));
  return (m.length >= 3 ? m : (['opus', 'sonnet', 'opus'] as Modelo[])).slice(0, 5);
};
