// Sesiones de navegador: la persona inicia sesión una vez y cada agente recibe una copia del perfil.
import { emitir } from '../base/bus.ts';
import { DIR } from '../base/constantes.ts';
import { claveCarpeta, normP, rutaLocal, unir } from '../base/rutas.ts';
import { enLinux } from '../base/sistema.ts';
import { slugC, uid } from '../base/texto.ts';
import { chatSis } from '../dominio/chat.ts';
import { MSURL } from '../dominio/constantes.ts';
import { efimera, enMarcha } from '../dominio/efimeras.ts';
import { distroEn, entDe, entGeneral } from '../dominio/entornos.ts';
import { S, home } from '../dominio/estado.ts';
import { agente, entregar, tarea } from '../dominio/tareas.ts';
import type { PedidoLogin } from '../dominio/acciones.ts';
import type { IdEntorno, Login, SesionNav, Tarea } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { automata, navExe, procsPerfil } from '../puente/navegador.ts';
import { avisar } from './avisos.ts';
import { guardar } from './guardado.ts';

const dirSes = (sl: string) => unir(home, '.gestos', 'sesiones', sl);
const cuentasOk = () => (S.cuentas || []).filter(c => c.estado === 'ok');
/** En WSL no se copian: las cookies están cifradas por Windows y un navegador de Linux no las puede leer. */
export async function prepSesiones(t: Pick<Tarea, 'id' | 'proyectoId'>, ent: IdEntorno) {
  const C = ent === 'windows' ? cuentasOk() : [];
  if (!C.length) return [];
  const R: SesionNav[] = [],
    exe = enLinux() ? (await navExe()) || undefined : undefined;
  for (const c of C) {
    const d = unir(home, '.gestos', 'pw', t.id, c.slug);
    try {
      await D.browser.copiarPerfil(dirSes(c.slug), d);
      R.push({ cuenta: c.cuenta, slug: c.slug, dir: d, ...(exe && { exe }) });
    } catch {}
  }
  if (R.length) {
    S.pwDirs = S.pwDirs || [];
    if (!S.pwDirs.some(x => x.t === t.id)) S.pwDirs.push({ t: t.id, p: t.proyectoId });
  }
  return R;
}
export function limpiarPw() {
  const Q: NonNullable<typeof S.pwDirs> = [];
  for (const x of S.pwDirs || []) {
    const t = tarea(x.t),
      e = efimera(x.t);
    if ((t && t.estado !== 'hecha') || (e && enMarcha(e))) {
      Q.push(x);
      continue;
    }
    D.fs.rm(unir(home, '.gestos', 'pw', x.t), { recursive: true, force: true }).catch(() => {});
    D.fs.rm(DIR + '/mcp-' + x.p + '-' + x.t + '.json', { force: true }).catch(() => {});
  }
  S.pwDirs = Q;
}
export function pedirLogin(o: PedidoLogin, t: Tarea | null) {
  const cu = String(o.cuenta || '').trim(),
    sl = cu && !o.propio ? slugC(cu) : '';
  const pedido = String(o.perfil || '').trim(),
    perfil = sl ? dirSes(sl) : normP(rutaLocal(pedido, distroEn(t ? entDe(t) : entGeneral())) || pedido);
  if (!perfil) return null;
  S.logins = S.logins || [];
  const urls = (Array.isArray(o.urls) ? o.urls : [o.urls])
    .map(String)
    .filter(u => /^https?:\/\//.test(u))
    .slice(0, 8);
  let L = S.logins.find(l => l.estado === 'abierta' && claveCarpeta(l.perfil) === claveCarpeta(perfil));
  if (L) {
    if (t && !L.tareas.includes(t.id)) L.tareas.push(t.id);
    for (const u of urls) if (!L.urls.includes(u)) L.urls.push(u);
    return L;
  }
  L = {
    id: uid(),
    perfil,
    urls,
    cuenta: String(o.cuenta || '').slice(0, 120),
    // La copia que reciben los agentes la tiene que abrir el mismo navegador: Edge en Windows, el que haya en Linux.
    nav: (sl && !enLinux()) || o.navegador === 'msedge' ? 'msedge' : 'chrome',
    sesion: sl || undefined,
    tareas: t ? [t.id] : [],
    estado: 'abierta',
    creada: Date.now()
  };
  S.logins.push(L);
  if (sl) {
    S.cuentas = S.cuentas || [];
    if (!S.cuentas.some(c => c.slug === sl)) S.cuentas.push({ cuenta: cu, slug: sl, estado: 'pendiente', desde: 0 });
  }
  if (S.logins.length > 30) S.logins = S.logins.filter(l => l.estado === 'abierta').concat(S.logins.filter(l => l.estado !== 'abierta').slice(-20));
  chatSis(
    `🔐 **${t ? agente(t) : 'Un agente'}** necesita que inicies sesión${L.cuenta ? ' con **' + L.cuenta + '**' : ''}. Te abro ${enLinux() ? 'el navegador' : L.nav === 'msedge' ? 'Edge' : 'Chrome'} con su perfil${L.urls.length ? ' en:\n' + L.urls.map(u => '- ' + u).join('\n') : ''}.${L.sesion ? '\n\nTildá **Mantener la sesión iniciada**: la sesión queda guardada para todos los agentes.' : ''}\n\nCuando termines, **cerrá esa ventana** y le aviso que siga (o tocá *Listo*).`,
    { login: L.id }
  );
  avisar('Iniciá sesión en la ventana que te abro' + (L.cuenta ? ' (' + L.cuenta + ')' : ''));
  abrirLogin(L);
  return L;
}
export async function abrirLogin(L: Login) {
  const exe = await navExe(L.nav);
  if (!exe) {
    chatSis(`No encontré Chrome${enLinux() ? ', Chromium' : ''} ni Edge instalados para abrir el login.`);
    emitir('todo');
    return;
  }
  for (const p of await procsPerfil(L.perfil)) if (automata(p)) await D.browser.kill(p.pid).catch(() => {});
  try {
    await D.browser.launch(exe, [
      '--user-data-dir=' + L.perfil,
      '--new-window',
      '--no-first-run',
      '--no-default-browser-check',
      // Sin esto las cookies quedan cifradas con el llavero del escritorio, y el navegador sin ventana de un agente no lo usa.
      ...(enLinux() ? ['--password-store=basic'] : []),
      ...(L.urls.length ? L.urls : ['about:blank'])
    ]);
  } catch (e) {
    chatSis('No pude abrir el navegador: ' + (e as Error).message);
    emitir('todo');
    return;
  }
  vigiaLogin(L);
}
const vigias = new Map<string, ReturnType<typeof setInterval>>();
/** Da el login por listo cuando la persona cierra la ventana que se le abrió. */
export function vigiaLogin(L: Login) {
  if (vigias.has(L.id)) return;
  let visto = false,
    ceros = 0;
  const iv = setInterval(async () => {
    if (L.estado !== 'abierta') {
      clearInterval(iv);
      vigias.delete(L.id);
      return;
    }
    const ps = (await procsPerfil(L.perfil)).filter(p => !automata(p));
    if (ps.length) {
      visto = true;
      ceros = 0;
    } else if (visto && ++ceros >= 2) {
      clearInterval(iv);
      vigias.delete(L.id);
      loginListo(L, 'cerraste el navegador');
    }
  }, 5000);
  vigias.set(L.id, iv);
}
export async function loginListo(L: Login | undefined, como: string) {
  if (!L || L.estado !== 'abierta') return;
  if (L.sesion) {
    const e = await D.browser.estadoPerfil(L.perfil).catch(() => null);
    if (L.urls.some(u => MSURL.test(u)) && !e?.microsoft && !L.avisado) {
      L.avisado = true;
      chatSis(
        'No quedó guardada la sesión de ' +
          (L.cuenta || 'esa cuenta') +
          ' (¿tildaste "Mantener la sesión iniciada"?). Volvé a abrirla con ↗ y tildala, o tocá ✓ Listo si igual querés seguir.'
      );
      guardar();
      emitir('todo');
      return;
    }
    const c = (S.cuentas || []).find(c => c.slug === L.sesion);
    if (c) {
      c.estado = 'ok';
      c.desde = Date.now();
    }
    if (!S.config.cuentaDef) S.config.cuentaDef = L.sesion;
  }
  if (L.estado !== 'abierta') return;
  L.estado = 'hecha';
  L.cerrada = Date.now();
  const ns: string[] = [];
  for (const id of L.tareas) {
    const t = tarea(id);
    if (!t || t.estado === 'hecha') continue;
    ns.push(agente(t));
    if (L.sesion) t.cuenta = L.sesion;
    const msg = L.sesion
      ? `La persona ya inició sesión con ${L.cuenta}: desde este turno tu navegador tiene esa sesión (ver la nota de HiveAgents). Seguí con la tarea.`
      : `La persona ya inició sesión en el perfil ${L.perfil}${L.cuenta ? ' (' + L.cuenta + ')' : ''}. Seguí con la tarea usando ese perfil en modo headless.`;
    entregar(t, msg);
  }
  L.como = como;
  L.avisados = ns;
  if (!(S.orqHist || []).some(m => m.login === L.id)) chatSis(`✅ Login listo (${como}).${ns.length ? ' Les avisé a ' + ns.join(', ') + '.' : ''}`);
  guardar();
  emitir('todo');
  emitir('planificar');
}
export function olvidarSesion(slug: string) {
  S.cuentas = (S.cuentas || []).filter(c => c.slug !== slug);
  D.fs.rm(dirSes(slug), { recursive: true, force: true }).catch(() => {});
  if (S.config.cuentaDef === slug) S.config.cuentaDef = cuentasOk()[0]?.slug;
}
