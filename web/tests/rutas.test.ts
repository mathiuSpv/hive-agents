import assert from 'node:assert/strict';
import test from 'node:test';
import { claveCarpeta, claveRuta, distroDe, nombreDe, normP, relativa, rutaEn, rutaLocal, unir } from '../src/base/rutas.ts';
import { ponerSistema } from '../src/base/sistema.ts';

test('rutaEn convierte entre las tres formas, ida y vuelta', () => {
  for (const [win, linux] of [
    ['C:\\Mis Cosas\\año\\a.txt', '/mnt/c/Mis Cosas/año/a.txt'],
    ['D:\\', '/mnt/d'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\ana\\x.md', '/home/ana/x.md'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\ana\\Mis Cosas\\Año ñandú 🐝\\a.txt', '/home/ana/Mis Cosas/Año ñandú 🐝/a.txt'],
    ['\\\\wsl.localhost\\Ubuntu\\', '/'],
    ['\\\\wsl.localhost\\Ubuntu\\mnt\\datos\\a', '/mnt/datos/a']
  ] as const) {
    assert.equal(rutaEn('linux', win, 'Ubuntu'), linux);
    assert.equal(rutaEn('windows', linux, 'Ubuntu'), win);
    assert.equal(rutaEn('windows', win, 'Ubuntu'), win);
    assert.equal(rutaEn('linux', linux, 'Ubuntu'), linux);
  }
});
test('rutaEn acepta las variantes de cada forma', () => {
  assert.equal(rutaEn('linux', '\\\\wsl$\\Ubuntu\\home\\ana\\', 'ubuntu'), '/home/ana');
  assert.equal(rutaEn('linux', '//wsl.localhost/Ubuntu/home/ana', 'Ubuntu'), '/home/ana');
  assert.equal(rutaEn('linux', '\\\\WSL.LOCALHOST\\Ubuntu\\home\\Ana', 'Ubuntu'), '/home/Ana', 'el servidor no distingue mayúsculas; la carpeta sí');
  assert.equal(rutaEn('windows', 'c:/demo/'), 'C:\\demo');
  assert.equal(rutaEn('windows', '\\\\wsl.localhost\\Ubuntu\\mnt\\c\\demo'), 'C:\\demo', 'el disco de Windows visto desde la distro');
  assert.equal(rutaEn('windows', '/mnt/c', 'Ubuntu'), 'C:\\');
});
test('rutaEn da null si no es absoluta, no se ve desde ahí o es otro equipo de la red', () => {
  for (const r of ['', 'mala', 'a\\b', '~/x', 'C:x', '\\\\servidor\\carpeta\\x', '\\\\wsl.localhost', '//servidor/x']) assert.equal(rutaEn('windows', r, 'Ubuntu'), null, r);
  assert.equal(rutaEn('windows', '/home/ana'), null, 'sin distro no se sabe de quién es');
  assert.equal(rutaEn('linux', '\\\\wsl.localhost\\Debian\\home\\x', 'Ubuntu'), null);
});
test('distroDe, claveRuta y relativa', () => {
  assert.deepEqual(
    ['\\\\wsl$\\Debian\\x', 'C:\\x', '\\\\wsl.localhost\\Ubuntu\\mnt\\c\\x', '/home/x', ''].map(distroDe),
    ['Debian', '', '', '', '']
  );
  const iguales = ['C:\\Demo\\A.txt', 'c:/demo/a.txt', '/mnt/c/Demo/a.txt', '\\mnt\\c\\demo\\a.txt'];
  assert.equal(new Set(iguales.map(claveRuta)).size, 1);
  assert.equal(new Set(['\\\\wsl.localhost\\U\\home\\a', '/home/A', '\\home\\a'].map(claveRuta)).size, 1);
  assert.equal(relativa('C:\\demo\\src\\a.ts', 'c:\\demo'), 'src\\a.ts');
  assert.equal(relativa('/mnt/c/demo/src/a.ts', 'C:\\demo'), 'src/a.ts');
  assert.equal(relativa('/home/ana/demo/Src/a.ts', '\\\\wsl.localhost\\U\\home\\ana\\demo'), 'Src/a.ts');
  assert.equal(relativa('C:\\demo2\\a.ts', 'C:\\demo'), 'C:\\demo2\\a.ts');
  assert.equal(relativa('a.ts', ''), 'a.ts');
});
test('rutaLocal, unir, nombreDe y claveCarpeta en Windows', () => {
  assert.equal(rutaLocal('/home/ana/x', 'Ubuntu'), '\\\\wsl.localhost\\Ubuntu\\home\\ana\\x');
  assert.equal(rutaLocal('c:/demo/'), 'C:\\demo');
  assert.equal(unir('C:\\demo\\', 'a', 'b.txt'), 'C:\\demo\\a\\b.txt');
  assert.deepEqual(['C:\\x\\demo', 'C:/x/demo/'].map(nombreDe), ['demo', 'demo']);
  assert.equal(claveCarpeta('C:\\Demo'), claveCarpeta('/mnt/c/demo'));
  assert.notEqual(claveCarpeta('\\\\wsl.localhost\\A\\x'), claveCarpeta('\\\\wsl.localhost\\B\\x'), 'cada distro tiene su disco');
});
test('en Linux hay una sola forma, con mayúsculas y barras invertidas como cualquier otro signo', t => {
  ponerSistema('linux');
  t.after(() => ponerSistema('windows'));
  assert.deepEqual(['/a//b/', '/', '/a\\b', 'a/b', '~/a', 'C:\\a', ''].map(r => rutaLocal(r)), ['/a/b', '/', '/a\\b', null, null, null, null]);
  assert.equal(unir('/home/ana/', '.gestos', 'x'), '/home/ana/.gestos/x');
  assert.deepEqual(['/a/Mi\\Repo/', '/'].map(nombreDe), ['Mi\\Repo', '']);
  assert.deepEqual([' /a/b// ', '/'].map(normP), ['/a/b', '/']);
  assert.notEqual(claveRuta('/a/B'), claveRuta('/a/b'));
  assert.notEqual(claveCarpeta('/a/B'), claveCarpeta('/a/b'));
  assert.equal(claveCarpeta('/a/B/'), claveCarpeta('/a/B'));
  assert.equal(relativa('/a/B/c.ts', '/a/B'), 'c.ts');
  assert.equal(relativa('/a/b/c.ts', '/a/B'), '/a/b/c.ts');
  assert.equal(relativa('/x/c.ts', ''), '/x/c.ts');
});
