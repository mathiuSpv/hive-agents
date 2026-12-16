import assert from 'node:assert/strict';
import test from 'node:test';
import { claveRuta, distroDe, relativa, rutaEn } from '../src/base/rutas.ts';

test('rutaEn convierte entre las tres formas, ida y vuelta', () => {
  for (const [win, linux] of [
    ['C:\\Mis Cosas\\año\\a.txt', '/mnt/c/Mis Cosas/año/a.txt'],
    ['D:\\', '/mnt/d'],
    ['\\\\wsl.localhost\\Ubuntu\\home\\ana\\x.md', '/home/ana/x.md'],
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
