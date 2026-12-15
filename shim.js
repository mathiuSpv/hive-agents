/*
  Puente JS de HiveAgents: expone window.claude.use('desktop') con la misma forma que la API de apps de escritorio,
  respaldada por el proceso Go (gx_call para llamadas, __gx.done/__gx.ev/__gx.tray para respuestas y eventos).
  Lo inyecta main.go antes de cargar la página; la página no necesita cambios para correr dentro de HiveAgents.
*/
(() => {
  const pend = new Map(), handlers = {}, trayClicks = [];
  let n = 0;
  const call = (m, ...a) => new Promise((res, rej) => {
    const id = ++n;
    pend.set(id, { res, rej });
    window.gx_call(id, m, JSON.stringify(a)).catch(e => { pend.delete(id); rej(e instanceof Error ? e : new Error(String(e))) });
  });
  const fire = (L, t, args) => (L[t] || []).forEach(f => { try { f(...args) } catch (e) { console.error(e) } });
  window.__gx = {
    done(id, ok, v) { const p = pend.get(id); if (!p) return; pend.delete(id); ok ? p.res(v) : p.rej(new Error(v)) },
    ev(id, t, d) {
      const L = handlers[id]; if (!L) return;
      if (t === 'error') fire(L, t, [new Error(d)]);
      else if (t === 'exit' || t === 'close') fire(L, t, d);
      else fire(L, t, [d]);
      if (t === 'close') delete handlers[id];
    },
    tray(i) { const f = trayClicks[i]; if (f) f({}) }
  };
  function spawn(cmd, args = [], o = {}) {
    const id = 'p' + (++n), L = {};
    handlers[id] = L;
    const on = (t, f) => { (L[t] = L[t] || []).push(f) };
    const st = call('spawn', id, cmd, args, o).catch(e => { fire(L, 'error', [e]); fire(L, 'close', [-1, null]); delete handlers[id]; throw e });
    st.catch(() => {});
    return {
      pid: st.then(r => r?.pid ?? null, () => null),
      stdout: { on: (e, f) => on('stdout', f) },
      stderr: { on: (e, f) => on('stderr', f) },
      stdin: { write: d => st.then(() => call('stdin', id, d, false)), end: () => st.then(() => call('stdin', id, '', true)) },
      on: (e, f) => on(e, f),
      kill: () => st.then(() => call('kill', id)),
      soltar: () => st.then(() => call('soltar', id))
    };
  }
  const D = Object.freeze({
    window: {
      show: () => call('show'), hide: () => call('hide')
    },
    app: { dock: { setIcon: u => call('setIcon', u) }, ventanaChat: t => call('ventanaChat', t) },
    fs: {
      readFile: (p, e) => call('readFile', p, e || 'utf8'),
      writeFile: (p, d, e) => call('writeFile', p, d, e || 'utf8'),
      appendFile: (p, d, e) => call('appendFile', p, d, e || 'utf8'),
      readdir: p => call('readdir', p), stat: p => call('stat', p), lstat: p => call('stat', p),
      exists: p => call('exists', p), mkdir: (p, o) => call('mkdir', p, !!o?.recursive),
      rm: (p, o) => call('rm', p, !!o?.recursive, !!o?.force), rmdir: p => call('rm', p, false, false),
      rename: (a, b) => call('rename', a, b), copyFile: (a, b) => call('copyFile', a, b), realpath: p => call('realpath', p)
    },
    childProcess: { exec: (c, o) => call('exec', c, o || {}), spawn },
    proc: { arbol: pid => call('arbol', pid) },
    os: { platform: async () => 'win32', arch: async () => 'x64', homedir: () => call('homedir') },
    shell: { openPath: p => call('openPath', p), showItemInFolder: p => call('showItem', p), trashItem: p => call('trash', p) },
    notification: { show: o => call('notify', String(o?.body ?? '')) },
    idx: { sync: l => call('idxSync', l), rel: q => call('idxRel', q), refs: id => call('idxRefs', id), dirs: id => call('idxDirs', id), arch: id => call('idxArch', id), uso: () => call('ultimoUso') },
    artifact: { leer: (link, exe) => call('artifact', link, exe) },
    browser: { launch: (exe, args) => call('launch', exe, args || []), procs: f => call('procs', f), kill: pid => call('killpid', pid), copiarPerfil: (src, dst) => call('perfilCopia', src, dst), estadoPerfil: dir => call('perfilEstado', dir) },
    tray: {
      set: o => {
        trayClicks.length = 0;
        const items = (o?.menu || []).map((it, i) => { trayClicks[i] = it.click; return { label: it.label || '', enabled: it.enabled !== false, sep: it.type === 'separator' } });
        return call('tray', o?.icon || '', o?.toolTip || o?.title || '', items);
      },
      remove: async () => {}
    },
    globalShortcut: { register: async () => false, unregister: async () => {}, unregisterAll: async () => {} }
  });
  const log = m => { try { window.gx_call(0, 'log', JSON.stringify([String(m)])) } catch {} };
  window.addEventListener('error', e => log('error: ' + (e.error?.stack || e.message)));
  window.addEventListener('unhandledrejection', e => log('promesa: ' + (e.reason?.stack || e.reason)));
  window.claude = { use: async name => name === 'desktop' ? D : null };
})();
