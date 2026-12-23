// Íconos, nombres y colores que se repiten en la pantalla.
import type { Entrada, PasoOrq } from '../dominio/tipos.ts';
import type { Filtro } from './ui.ts';
import { S } from '../dominio/estado.ts';
import { cat } from '../dominio/eventos.ts';

const PAL = ['#3b7be0', '#12a39a', '#8a5ee6', '#e07b24', '#d6407f', '#7d9a2a', '#c9a227', '#5f7a8c'];
export const pcol = (id: string) => {
  const i = S.proyectos.findIndex(p => p.id === id);
  return i < 0 ? '#7d8891' : PAL[i % PAL.length];
};
export const CC: Record<string, string> = {
  porhacer: 'var(--mute)',
  trabajando: 'var(--run)',
  esperando: 'var(--red)',
  revisar: 'var(--ink)',
  hecha: 'var(--line)'
};
const sv = (d: string) =>
  `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICO: Record<string, string> = {
  read: sv('<path d="M4 1.5h5.5L13 5v9.5H4z"/><path d="M9.5 1.5V5H13M6 8.5h5M6 11h5"/>'),
  edit: sv('<path d="M2.5 13.5l.8-3.2 7.5-7.5 2.4 2.4-7.5 7.5z"/><path d="M9.3 4.3l2.4 2.4"/>'),
  cmd: sv('<rect x="1.5" y="2.5" width="13" height="11" rx="1.5"/><path d="M4.5 6l2 2-2 2M8.5 10.5h3"/>'),
  search: sv('<circle cx="7" cy="7" r="4.2"/><path d="M10.2 10.2l3.8 3.8"/>'),
  agent: sv(
    '<circle cx="5.5" cy="5.5" r="2.2"/><circle cx="11" cy="6.5" r="1.8"/><path d="M1.8 13.5c.5-2.6 2-3.8 3.7-3.8s3.2 1.2 3.7 3.8M9.5 10.2c1.7-.4 3.6.6 4.2 3.3"/>'
  ),
  web: sv('<circle cx="8" cy="8" r="6"/><path d="M2 8h12M8 2c2 2 2 10 0 12M8 2c-2 2-2 10 0 12"/>'),
  mcp: sv('<path d="M6 1.5v3M10 1.5v3M4 4.5h8v3a4 4 0 01-8 0zM8 11.5v3"/>'),
  other: sv('<circle cx="8" cy="8" r="2.5"/>'),
  txt: sv('<path d="M2 3h12v8H7l-3.5 3v-3H2z"/>'),
  den: sv('<rect x="3" y="7" width="10" height="7" rx="1.2"/><path d="M5.2 7V5a2.8 2.8 0 015.6 0v2"/>'),
  yo: sv('<path d="M2 8h10.5M9 4.5L12.5 8 9 11.5"/>'),
  fin: sv('<path d="M3.5 14.5v-13M3.5 2h8.5l-2 3 2 3H3.5"/>'),
  emp: sv('<path d="M10.5 2a3.5 3.5 0 00-3.3 4.6L2 11.8 4.2 14l5.2-5.2A3.5 3.5 0 0014 5.5l-2 2-2-.5-.5-2 2-2a3.5 3.5 0 00-1-.1z"/>'),
  cpu: sv(
    '<rect x="4" y="4" width="8" height="8" rx="1.2"/><path d="M6.5 6.5h3v3h-3zM6 1.5V4M10 1.5V4M6 12v2.5M10 12v2.5M1.5 6H4M1.5 10H4M12 6h2.5M12 10h2.5"/>'
  ),
  rayo: sv('<path d="M9.2 1.5L3.5 9h4l-.8 5.5L12.5 7h-4z" fill="currentColor"/>'),
  lid: sv('<circle cx="8" cy="5" r="2.6"/><path d="M3 14c.6-3 2.6-4.5 5-4.5s4.4 1.5 5 4.5"/>'),
  pm: sv(
    '<rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/>'
  ),
  vos: sv('<circle cx="7" cy="5" r="2.6"/><path d="M2 14c.6-3 2.6-4.5 5-4.5 1 0 1.9.2 2.6.7M9.5 12.2l1.6 1.6 3.2-3.3"/>')
};
/** El ícono de un paso de la actividad. */
export const icoDe = (x: Entrada) => ICO[x.k === 'tool' ? cat(x.tool) : x.k] || ICO.other;
export const NOM: Record<string, string> = {
  read: 'Leyó',
  edit: 'Editó',
  cmd: 'Ejecutó',
  search: 'Buscó',
  agent: 'Delegó',
  web: 'Consultó la web',
  mcp: 'Usó un conector'
};
export const FIL: [filtro: Filtro, icono: string, nombre: string][] = [
  ['todo', '☰', 'Todo'],
  ['msg', '💬', 'Mensajes'],
  ['arch', '📄', 'Archivos'],
  ['cmd', '⌨', 'Comandos'],
  ['bloq', '⛔', 'Bloqueos y errores']
];
export const OQI: Record<PasoOrq['k'], string> = { pen: '💭', tool: '🔧', sub: '↳', txt: '💬', err: '⚠️' };
