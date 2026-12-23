import assert from 'node:assert/strict';
import test from 'node:test';
import { md } from '../src/base/markdown.ts';
import { normP } from '../src/base/rutas.ts';
import { esc, slugC } from '../src/base/texto.ts';
import { dur, rel } from '../src/base/tiempo.ts';

test('md escapa el HTML en todos los bloques', () => {
  for (const s of [
    '<img src=x onerror=1>',
    '# <b>',
    '- <i>',
    '| <u> |\n|---|\n| <s> |',
    '```\n<script>\n```',
    '`<a>`',
    '[x](https://a.test/"onclick="1)'
  ])
    assert.doesNotMatch(md(s), /<(img|i|u|s|a|script)[\s>]|"onclick/, s);
});
test('md arma párrafos, listas, tablas y código', () => {
  assert.equal(md('**a** *b*\nc'), '<p><b>a</b> <i>b</i><br>c</p>');
  assert.equal(md('3. x\n4. y\n   z'), '<ol start="3"><li>x</li><li>y<br>z</li></ol>');
  assert.equal(md('- x\n\n- y'), '<ul><li>x</li><li>y</li></ul>');
  assert.equal(md('| a |\n|---|\n| b |'), '<table><tr><th>a</th></tr><tr><td>b</td></tr></table>');
  assert.equal(md('```js\n**x**\n```'), '<pre><code>**x**</code></pre>');
  assert.equal(md(null), '');
});
test('texto y rutas', () => {
  assert.equal(esc(`<"'&>`), '&lt;&quot;&#39;&amp;&gt;');
  assert.equal(esc(0), '0');
  assert.equal(normP(' C:/a/b// '), 'C:\\a\\b');
  assert.equal(slugC('Ana.Gómez@X.com'), 'ana_g_mez_x_com');
});
test('tiempos', () => {
  assert.equal(rel(Date.now() - 5 * 6e4), 'hace 5 min');
  assert.equal(rel(Date.now() - 50 * 36e5), 'hace 2 d');
  assert.equal(rel(), '');
  assert.equal(dur(95 * 6e4), '1 h 35 min');
});
