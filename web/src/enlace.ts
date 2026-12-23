// En Linux la ventana es Chrome: gx_call va por un WebSocket local en lugar de WebView2 (ver internal/ventana/servidor_linux.go).
// La dirección trae un código que sirve una sola vez; a cambio, el primer mensaje de Go es la clave de la sesión, que queda
// en sessionStorage para poder recargar. Los demás mensajes son JavaScript para correr acá, igual que en WebView2.
// Se compila aparte y se carga antes que shim.ts.

declare global {
  interface Window {
    /** Los archivos de cada pedido de rutas, para que Go los mire desde DevTools. */
    __gxSoltados: Map<string, ArrayLike<unknown>>;
  }
}

const CLAVE = 'gx';
const codigo = /^#gx=(\w+)$/.exec(location.hash)?.[1];
history.replaceState(null, '', '/');
const ws = new WebSocket(`ws://${location.host}/gx?clave=${codigo || sessionStorage.getItem(CLAVE) || ''}`);
/** Lo que se pide antes de que abra. null cuando ya se puede mandar. */
let cola: string[] | null = [];
let cortado = false;

function mandar(id: number, metodo: string, args: string) {
  if (cortado) return Promise.reject(new Error('EPIPE: se cortó la conexión con HiveAgents'));
  const m = JSON.stringify([id, metodo, args]);
  if (cola) cola.push(m);
  else ws.send(m);
  return Promise.resolve();
}
ws.onmessage = e => {
  if (cola) {
    sessionStorage.setItem(CLAVE, e.data as string);
    for (const m of cola) ws.send(m);
    cola = null;
  } else (0, eval)(e.data as string);
};
// La app se cerró o esta ventana quedó vieja: acá ya no funciona nada.
ws.onclose = () => {
  cortado = true;
  window.close();
  const p = document.createElement('p');
  p.id = 'gx-cortado';
  p.textContent = 'HiveAgents se cerró. Podés cerrar esta ventana.';
  p.style.cssText = 'position:fixed;inset:0;z-index:9999;margin:0;display:grid;place-items:center;background:#111;color:#eee;font:16px system-ui';
  document.documentElement.append(p);
};
// Al recargar o cerrar también se corta, pero ahí no hay nada que avisar.
addEventListener('pagehide', () => {
  ws.onclose = null;
});

window.gx_call = mandar;
window.__gxSoltados = new Map();
// La misma forma que tiene en WebView2, para soltados.ts.
(window.chrome ||= {}).webview = {
  postMessageWithAdditionalObjects(m, archivos) {
    const id = m.slice('gx_drop:'.length);
    window.__gxSoltados.set(id, archivos);
    setTimeout(() => window.__gxSoltados.delete(id), 10000);
    void mandar(0, 'gx_drop', JSON.stringify({ id, n: archivos.length }));
  }
};
export {};
