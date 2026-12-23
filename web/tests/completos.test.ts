// Los tests que no tienen con qué correr se saltean, y en el resumen eso parece un éxito. Este falla y dice qué falta.
import assert from 'node:assert/strict';
import test from 'node:test';
import { chromeCompleto, hayGo, hayNavegador } from './pagina.ts';

test('está todo para correr los tests, sin saltear ninguno', { skip: !!process.env.SALTEAR && 'se pidió con SALTEAR' }, () => {
  const faltan: string[] = [];
  if (!hayNavegador) faltan.push('el navegador sin ventana: npx playwright-core install chromium-headless-shell');
  if (process.platform === 'linux') {
    if (!hayGo) faltan.push('go en el PATH, para compilar la app: export PATH="$PATH:/ruta/de/go/bin"');
    if (!chromeCompleto) faltan.push('el navegador completo, para el modo app: npx playwright-core install chromium');
  }
  assert.ok(!faltan.length, `Hay tests que se saltean porque falta:\n- ${faltan.join('\n- ')}\nPara correr el resto igual: SALTEAR=1 npm test`);
});
