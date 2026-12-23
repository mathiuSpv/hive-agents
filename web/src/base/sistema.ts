// El sistema donde corre HiveAgents. Lo informa Go al conectar; cambia cómo se escriben y se comparan las rutas.

export type Sistema = 'windows' | 'linux';
let sistema: Sistema = 'windows';
export const ponerSistema = (s: Sistema) => void (sistema = s);
export const enLinux = () => sistema === 'linux';
export const nomSistema = () => (enLinux() ? 'Linux' : 'Windows');
