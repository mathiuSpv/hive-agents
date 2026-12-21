// Carga los .md como texto, igual que esbuild con --loader:.md=text. Se precarga con node --import en npm test.
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, contexto, siguiente) {
    if (!url.startsWith('file:') || !url.endsWith('.md')) return siguiente(url, contexto);
    return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(readFileSync(fileURLToPath(url), 'utf8'))};` };
  }
});
