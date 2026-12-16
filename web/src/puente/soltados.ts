// Rutas reales de los archivos que se sueltan en la ventana: el navegador no las da, las resuelve Go.

declare global {
  interface Window {
    chrome?: { webview?: { postMessageWithAdditionalObjects(m: string, o: ArrayLike<unknown>): void } };
    /** La llama Go con las rutas de los archivos de un pedido. */
    gx_drop(id: string, rutas: unknown): void;
  }
}

const dropEsp = new Map<string, (rutas: unknown) => void>();
let dropN = 0;
/** Devuelve [] si Go no contesta en 2 s o no hay ventana nativa. */
export function rutasReales(F: File[]) {
  return new Promise<(string | undefined)[]>(res => {
    const id = 'd' + ++dropN;
    let ok = false;
    const fin = (R: unknown) => {
      if (ok) return;
      ok = true;
      dropEsp.delete(id);
      res(Array.isArray(R) ? R : []);
    };
    dropEsp.set(id, fin);
    window.gx_drop = (id, R) => dropEsp.get(id)?.(R);
    try {
      window.chrome!.webview!.postMessageWithAdditionalObjects('gx_drop:' + id, F);
    } catch {
      fin([]);
    }
    setTimeout(() => fin([]), 2000);
  });
}
