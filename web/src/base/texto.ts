// Utilidades de texto sin estado: escape de HTML e identificadores.

export const esc = (v: unknown) =>
  String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
export const uid = () =>
  crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = crypto.getRandomValues(new Uint8Array(1))[0]! & 15;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      });
export const slugC = (c: unknown) =>
  String(c || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 60);
/** Un valor suelto, una lista o nada, siempre como lista. */
export const lista = (v: unknown): unknown[] => (Array.isArray(v) ? v : v ? [v] : []);
