/** Corre f de a una por vez. Los pedidos que llegan mientras corre se juntan en una sola pasada más, que empieza cuando termina la actual. */
export function deAUna(f: () => Promise<void>): () => Promise<void> {
  let corre: Promise<void> | null = null,
    sigue: Promise<void> | null = null;
  const pasar = () =>
    (corre = f().finally(() => {
      corre = null;
    }));
  return () => {
    if (sigue) return sigue;
    if (!corre) return pasar();
    return (sigue = corre
      .catch(() => {})
      .then(() => {
        sigue = null;
        return pasar();
      }));
  };
}
