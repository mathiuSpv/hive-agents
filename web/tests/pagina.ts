// Sirve la interfaz compilada igual que web.go y la abre en un navegador sin ventana con el puente simulado.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, globSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { homedir } from 'node:os';
import { extname, join } from 'node:path';
import { chromium, type LaunchOptions, type Page } from 'playwright-core';
// @ts-expect-error se inyecta tal cual en el navegador, sin tipos
import { puenteSimulado } from './puente-simulado.js';

const RAIZ = join(import.meta.dirname, '..');
const TIPOS: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2'
};
/** Navegador a usar: CHROME si está definida; si no, el que instala `npx playwright-core install chromium-headless-shell`. */
export const navegador: LaunchOptions = { headless: true, ...(process.env.CHROME && { executablePath: process.env.CHROME }) };
/** Se prueba abriéndolo: chromium.executablePath() da la ruta del Chromium completo, que es otro. Si está pero no abre, los tests fallan. */
export const hayNavegador = await chromium.launch(navegador).then(
  b => b.close().then(() => true),
  e => !/Executable doesn't exist/.test(String(e))
);
const CACHE = join(homedir(), '.cache/ms-playwright');
/** El navegador completo, que hace falta para el modo app: CHROME, o el que instala `npx playwright-core install chromium`. */
export const chromeCompleto = [process.env.CHROME, ...(existsSync(CACHE) ? globSync('chromium-*/chrome-linux*/chrome', { cwd: CACHE }).map(f => join(CACHE, f)) : [])].find(f => f && existsSync(f));
export const hayGo = !spawnSync('go', ['version']).error;
/** Rasterizado repetible: sin esto, los desenfoques varían unos píxeles entre corridas. */
const ESTABLE = [
  '--num-raster-threads=1',
  '--disable-partial-raster',
  '--disable-threaded-animation',
  '--disable-threaded-scrolling',
  '--disable-checker-imaging',
  '--force-color-profile=srgb',
  '--disable-lcd-text'
];
export const AHORA = new Date('2026-12-15T22:00:00-03:00').getTime();

export interface Opciones {
  estado: unknown;
  archivos?: Record<string, string>;
  guion?: unknown;
  lento?: { lectura?: number; escritura?: number };
}
export interface Abierta {
  page: Page;
  errores: string[];
  cerrar: () => Promise<void>;
}

/** Si la dirección sale de esta máquina. */
export const externa = (url: string) => !/^((https?|wss?):\/\/127\.0\.0\.1:|data:|blob:|about:|chrome:)/.test(url);

export async function abrir(o: Opciones): Promise<Abierta> {
  const indice = process.env.INDICE || join(RAIZ, 'index.html');
  const sv = createServer((q, r) => {
    const ruta = q.url === '/' ? indice : join(RAIZ, 'dist', q.url || '');
    if (!existsSync(ruta)) {
      r.statusCode = 404;
      return r.end();
    }
    r.setHeader('content-type', TIPOS[extname(ruta)] || 'text/plain');
    r.end(readFileSync(ruta));
  });
  await new Promise<void>(r => sv.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ ...navegador, args: ESTABLE });
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    reducedMotion: 'reduce'
  });
  const page = await ctx.newPage(),
    errores: string[] = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', m => {
    if (m.type() === 'error') errores.push(m.text());
  });
  ctx.on('request', q => externa(q.url()) && errores.push('Conexión externa: ' + q.url()));
  await page.clock.setFixedTime(AHORA);
  await page.addInitScript(puenteSimulado, {
    estado: o.estado,
    archivos: o.archivos,
    guion: { orquestador: [], agentes: {}, comite: {}, panel: [], ephemeral: [], ...(o.guion as object) },
    lento: o.lento
  });
  await page.goto(`http://127.0.0.1:${(sv.address() as AddressInfo).port}/`);
  return {
    page,
    errores,
    cerrar: async () => {
      await b.close();
      sv.close();
    }
  };
}

/** Espera a que una condición evaluada en la página sea verdadera. */
export const hasta = (p: Page, f: string, ms = 8000) => p.waitForFunction(f, undefined, { timeout: ms, polling: 50 });
