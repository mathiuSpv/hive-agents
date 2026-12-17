// Qué se puede hacer según el uso del plan: prioridades que se frenan, comité y panel.
import { COM_DEF, MOD, SECTORES } from './constantes.ts';
import { S } from './estado.ts';
import type { Escalacion, Modelo, Tarea } from './tipos.ts';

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
export const comSecs = () => {
  const v = (S.config.comiteSec || COM_DEF).filter(k => SECTORES[k]);
  return v.length ? v : COM_DEF;
};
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
