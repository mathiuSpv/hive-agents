// Configuración de MCP que recibe cada claude: la de la persona y la del proyecto, con Playwright siempre sin ventana.
import { DIR } from '../base/constantes.ts';
import { unir } from '../base/rutas.ts';
import { distroEn, rutaPara } from '../dominio/entornos.ts';
import { home } from '../dominio/estado.ts';
import type { IdEntorno, SesionNav } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { detectar } from './entornos.ts';

type Servidores = Record<string, { args?: unknown } | null>;

/** De quién es la configuración: un proyecto o, sin path, lo que corre en la carpeta personal. */
interface De {
  id: string;
  path?: string;
}
/** Escribe el archivo de configuración y devuelve su ruta, como la ve claude en ese entorno. Con una sesión de navegador, Playwright usa esa copia del perfil. */
export async function mcpEmp(p: De, ent: IdEntorno, t?: { id: string }, sm?: SesionNav) {
  let srv: Servidores = {};
  const distro = distroEn(ent),
    casa = distro ? (await detectar(ent)).casa : '';
  try {
    srv = { ...(JSON.parse(await D.fs.readFile((casa || '~') + '/.claude.json', 'utf8')).mcpServers || {}) };
  } catch {}
  try {
    srv = { ...srv, ...(JSON.parse(await D.fs.readFile((p.path || casa || home) + '/.mcp.json', 'utf8')).mcpServers || {}) };
  } catch {}
  for (const v of Object.values(srv)) {
    const a: unknown[] | null = Array.isArray(v?.args) ? v.args : null;
    if (a && a.some(x => String(x).includes('@playwright/mcp'))) {
      if (!a.includes('--headless')) a.push('--headless');
      if (sm) {
        while (a.includes('--isolated')) a.splice(a.indexOf('--isolated'), 1);
        const u = a.indexOf('--user-data-dir');
        if (u >= 0) a.splice(u, 2);
        if (!a.includes('--browser') && !a.includes('--executable-path')) a.push(...(sm.exe ? ['--executable-path', sm.exe] : ['--browser', 'msedge']));
        a.push('--user-data-dir', sm.dir);
      } else if (!a.includes('--isolated')) a.push('--isolated');
    }
  }
  const nm = 'mcp-' + p.id + (sm && t ? '-' + t.id : '') + '.json',
    ruta = DIR + '/' + nm;
  await D.fs.writeFile(ruta, JSON.stringify({ mcpServers: srv }, null, 1), 'utf8');
  return rutaPara(distro, unir(home, '.gestos', nm));
}
