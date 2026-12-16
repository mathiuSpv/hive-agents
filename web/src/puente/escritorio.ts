// Único lugar que usa window.claude. D es el puente con el sistema; está disponible después de conectar().
import { ponerSistema } from '../base/sistema.ts';
import { esperar } from '../base/tiempo.ts';
import type { Escritorio } from './contrato.ts';

declare global {
  interface Window {
    claude?: { use(nombre: string): Promise<Escritorio | null> };
  }
}

export let D: Escritorio;

/** Al elegir Salir en la bandeja, la app espera a que termine f (hasta 3 s). */
export const alSalir = (f: () => Promise<unknown>) => D.app.alSalir(f);
/** f recibe el comienzo del id de la tarea cuando se hace clic en su notificación. */
export const alTocarAviso = (f: (id: string) => void) => D.notification.alTocar(f);
/** La ventana está escondida o minimizada. */
export const oculta = () => document.hidden;

/** Espera hasta 15 s a que esté el puente. Devuelve false si no aparece. */
export async function conectar() {
  for (let i = 0; i < 75 && !window.claude?.use; i++) await esperar(200);
  const d = await window.claude?.use('desktop').catch(() => null);
  if (!d?.fs) return false;
  D = d;
  ponerSistema(await d.os.sistema());
  return true;
}
