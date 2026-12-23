// Fechas, duraciones y números como se muestran en pantalla.

export function rel(ts?: number) {
  if (!ts) return '';
  const m = Math.round((Date.now() - ts) / 6e4);
  if (m < 1) return 'recién';
  if (m < 60) return `hace ${m} min`;
  const h = Math.round(m / 60);
  return h < 24 ? `hace ${h} h` : `hace ${Math.round(h / 24)} d`;
}
export const hora = (ts?: number | null) => (ts ? new Date(ts).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }) : '');
/** 14:20, o con el día adelante si no es hoy. */
export const horaCorta = (ts: number) =>
  new Date(ts).toLocaleString('es-AR', {
    ...(new Date(ts).toDateString() !== new Date().toDateString() && { weekday: 'short', day: 'numeric' }),
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  });
export const fecha = (ts?: number | null) =>
  ts ? new Date(ts).toLocaleString('es-AR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
export const dur = (ms?: number) => {
  const m = Math.round((ms || 0) / 6e4);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
export const num = (n?: number) => (n || 0).toLocaleString('es-AR');
export const esperar = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
