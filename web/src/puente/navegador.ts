// Chrome y Edge instalados, y los procesos que usan un perfil.
import { normP } from '../base/texto.ts';
import { D } from './escritorio.ts';

type Navegador = 'chrome' | 'msedge';
/** Proceso del navegador, como lo devuelve el puente. */
interface ProcNav {
  pid: number;
  cmd?: string;
}

const NAVS: Record<Navegador, string[]> = {
  chrome: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'],
  msedge: ['C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe']
};
export const automata = (p: ProcNav) => /--remote-debugging|--headless/.test(p.cmd || '');
export async function navExe(n?: unknown) {
  const o: Navegador[] = n === 'msedge' ? ['msedge', 'chrome'] : ['chrome', 'msedge'];
  for (const k of o) for (const p of NAVS[k]) if (await D.fs.exists(p).catch(() => false)) return p;
  return null;
}
export async function procsPerfil(perfil: string): Promise<ProcNav[]> {
  try {
    const r = await D.browser.procs(normP(perfil));
    if (!r || !String(r).trim()) return [];
    const j = JSON.parse(r);
    return Array.isArray(j) ? j : [j];
  } catch {
    return [];
  }
}
