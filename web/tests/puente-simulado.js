// Puente simulado: se ejecuta en el navegador antes de la página y ocupa el lugar de shim.ts.
// No toca archivos ni procesos reales. El "claude" simulado responde según window.__guion.
// Las fechas salen del reloj fijo de la prueba y los UUID son correlativos, para que dos corridas sean comparables.
export function puenteSimulado({ estado, archivos, guion, lento }) {
  let n = 0,
    pid = 100,
    semilla = 7;
  const azar = () => (semilla = (semilla * 16807) % 2147483647) / 2147483647;
  Math.random = azar;
  crypto.randomUUID = () => `${(++n).toString(16).padStart(8, '0')}-0000-4000-8000-000000000000`;
  crypto.getRandomValues = a => {
    for (let i = 0; i < a.length; i++) a[i] = Math.floor(azar() * 4294967295);
    return a;
  };
  const F = { '~/.gestos/state.json': JSON.stringify(estado), ...archivos };
  const AGENTES = /^(~|C:\\Users\\demo|\\\\wsl\.localhost\\[^\\]+\\home\\ana)[\\/]\.claude[\\/]agents$/;
  const registro = [];
  const espera = ms => new Promise(r => setTimeout(r, ms));
  const anota = (m, ...a) => registro.push([m, ...a]);
  const fallo = (c, p) => {
    throw new Error(`${c}: ${p}`);
  };
  Object.assign(window, { __archivos: F, __registro: registro, __guion: guion, __vivos: new Set(), __sueltos: new Set(), __solapes: 0 });
  let escribiendo = 0;

  // En las respuestas del Orquestador, $CONSULTA y $TAREA se completan con los ids que recibió.
  // Un turno del guion es un texto final o {texto, usa:[{name,input,niega}], error, cuelga, freno}. Con freno, no contesta hasta
  // que la prueba agregue ese nombre a __sueltos: así el orden entre turnos no depende de lo que tarde cada uno.
  function turno(args, prompt) {
    const G = window.__guion,
      i = args.indexOf('-n'),
      nombre = i >= 0 ? args[i + 1] : '';
    const sis = args[args.indexOf('--append-system-prompt') + 1] || '';
    const ses = args[args.indexOf('--session-id') + 1 || args.indexOf('--resume') + 1];
    if (nombre.startsWith('Orquestador')) G.sesOrq = ses;
    if (ses && ses === G.sesOrq)
    {
      const t = G.orquestador.shift() ?? '{"respuesta":"ok","acciones":[]}',
        con = s => s.replace('$CONSULTA', /- id (\S+)/.exec(prompt)?.[1]).replace('$TAREA', /- tarea (\S+)/.exec(prompt)?.[1]);
      return typeof t === 'string' ? con(t) : { ...t, texto: con(t.texto) };
    }
    const sector = /sector ([^.]+)\. Revisá/.exec(prompt)?.[1];
    if (sector) return (G.comite[sector] || []).shift() ?? '```veredicto\n{"aprueba":true,"severidad":"baja","hallazgos":[]}\n```';
    if (prompt.includes('Sos parte de un panel')) return G.panel.shift() ?? '';
    if (sis.includes('Ephemeral task')) return G.ephemeral.shift() ?? 'Listo.';
    G.sesiones ||= {};
    for (const t of Object.keys(G.agentes)) if (nombre.includes(t)) G.sesiones[ses] = t;
    return G.agentes[G.sesiones[ses]]?.shift() ?? 'Terminé.';
  }
  function spawn(exe, args, o) {
    const L = {},
      id = ++pid;
    let entrada = '',
      vivo = true;
    const emite = (t, ...a) => (L[t] || []).forEach(f => f(...a));
    const cierra = c => {
      if (!vivo) return;
      vivo = false;
      window.__vivos.delete(id);
      emite('close', c);
    };
    window.__vivos.add(id);
    const linea = v => vivo && emite('stdout', JSON.stringify(v) + '\n');
    const corre = async () => {
      anota('spawn', exe, args, o, entrada);
      let t = turno(args, entrada);
      if (typeof t === 'string') t = { texto: t };
      await espera(20);
      while (t.freno && !window.__sueltos.has(t.freno)) await espera(5);
      linea({ type: 'system', subtype: 'init', model: 'claude-simulado' });
      (t.usa || []).forEach((u, i) => {
        linea({
          type: 'assistant',
          message: {
            model: 'claude-simulado',
            usage: { input_tokens: 10 },
            content: [{ type: 'tool_use', id: `u${id}-${i}`, name: u.name, input: u.input }]
          }
        });
        if (u.niega) linea({ type: 'system', subtype: 'permission_denied', tool_use_id: `u${id}-${i}`, tool_name: u.name });
        linea({
          type: 'user',
          message: { content: [{ type: 'tool_result', tool_use_id: `u${id}-${i}`, content: u.sale || 'hecho', is_error: !!u.niega }] }
        });
      });
      if (t.cuelga) return;
      linea({
        type: 'assistant',
        message: {
          model: 'claude-simulado',
          usage: { input_tokens: 50 },
          content: [
            { type: 'thinking', thinking: 'pienso' },
            { type: 'text', text: t.texto }
          ]
        }
      });
      linea({
        type: 'rate_limit_event',
        rate_limit_info: {
          unifiedWindows: { five_hour: { utilization: 0.3, resetsAt: 1797000000 }, seven_day: { utilization: 0.4, resetsAt: 1797500000 } }
        }
      });
      linea({
        type: 'result',
        result: t.texto,
        is_error: !!t.error,
        num_turns: 3,
        duration_ms: 65000,
        total_cost_usd: 0,
        duration_api_ms: 1,
        usage: { input_tokens: 100, output_tokens: 20 }
      });
      await espera(10);
      cierra(t.error ? 1 : 0);
    };
    return {
      pid: Promise.resolve(id),
      stdout: { on: (e, f) => (L.stdout ||= []).push(f) },
      stderr: { on: (e, f) => (L.stderr ||= []).push(f) },
      stdin: {
        write: async d => {
          entrada += d;
        },
        end: async () => {
          corre();
        }
      },
      on: (e, f) => (L[e] ||= []).push(f),
      kill: async () => {
        anota('kill');
        cierra(-1);
      },
      soltar: async () => anota('soltar'),
      arbol: async () => []
    };
  }
  const git = c => {
    if (c.includes('--is-inside-work-tree')) return 'true';
    if (c.includes('--show-toplevel')) return 'C:/proyectos/demo';
    if (c.includes('status --porcelain')) return window.__guion.git ?? '';
    if (c.includes('abbrev-ref') || c.includes('symbolic-ref')) return 'feature/1-demo';
    if (c.includes('remote get-url')) return 'https://github.com/x/demo.git';
    if (c.includes('rev-list')) return '0';
    if (c.startsWith('gh pr')) return '1';
    return '';
  };
  const reg =
    (m, f) =>
    async (...a) => {
      anota(m, ...a);
      return f ? f(...a) : undefined;
    };
  const D = {
    window: { show: reg('show') },
    app: { dock: { setIcon: async () => {} }, ventanaChat: reg('ventanaChat'), alSalir: f => (window.__alSalir = f) },
    fs: {
      readFile: async p => {
        if (lento?.lectura && p.endsWith('.claude.json')) await espera(lento.lectura);
        if (!(p in F) && AGENTES.test(p.replace(/[\\/]revisor\.md$/, ''))) return '---\nname: revisor\ndescription: Revisa el trabajo de otro agente.\n---\nRevisá con cuidado.\n';
        return p in F ? F[p] : fallo('ENOENT', p);
      },
      writeFile: async (p, d) => {
        if (p.endsWith('state.json.tmp')) {
          if (escribiendo) window.__solapes++;
          escribiendo++;
          if (lento?.escritura) await espera(lento.escritura);
          escribiendo--;
        } else anota('writeFile', p, d);
        F[p] = d;
      },
      appendFile: async (p, d) => {
        F[p] = (F[p] || '') + d;
      },
      // La persona tiene un agente en ~/.claude/agents, en Windows y en cada distro; los proyectos, ninguno.
      readdir: async p => (AGENTES.test(p) ? [{ name: 'revisor.md', isFile: true, isDirectory: false, isSymbolicLink: false }] : []),
      stat: async p => (/\.html$|adjunto/.test(p) ? { isFile: true, isDirectory: false } : fallo('ENOENT', p)),
      exists: reg('exists', () => true),
      mkdir: reg('mkdir'),
      rm: reg('rm'),
      rename: async (a, b) => {
        F[b] = F[a];
        delete F[a];
      },
      copyFile: reg('copyFile')
    },
    childProcess: { exec: reg('exec', c => (window.__guion.sinGit ? { stdout: '', stderr: 'no se reconoce', code: 1 } : { stdout: git(c), stderr: '', code: 0 })), spawn },
    entorno: {
      distros: async () => guion.distros || [],
      detectar: async d => {
        if (d) anota('detectar', d);
        const x = { falla: '', path: '/bin', ...(d ? { claude: `/home/ana/.local/bin/claude`, git: '/usr/bin/git', home: '/home/ana', casa: `\\\\wsl.localhost\\${d}\\home\\ana` } : { claude: 'C:\\Users\\demo\\.local\\bin\\claude.exe', git: 'C:\\git.exe', home: 'C:\\Users\\demo', casa: 'C:\\Users\\demo' }) };
        return { ...x, ...(guion.detecta?.[d || 'windows'] || {}) };
      },
      terminal: reg('terminal')
    },
    os: { homedir: async () => 'C:\\Users\\demo', sistema: async () => 'windows' },
    shell: { openPath: reg('openPath'), showItemInFolder: reg('showItem') },
    notification: { show: reg('notify'), alTocar: f => (window.__alTocar = f) },
    idx: {
      sync: async () => 0,
      rel: async () => [],
      refs: async () => [],
      dirs: async () => [],
      arch: async () => ['c:\\proyectos\\demo\\a.txt'],
      uso: async () => null
    },
    artifact: { leer: reg('artifact', () => 'C:\\Users\\demo\\.gestos\\artifacts\\x.html') },
    browser: {
      launch: reg('launch'),
      procs: async () => '',
      kill: reg('killpid'),
      copiarPerfil: reg('perfilCopia'),
      estadoPerfil: async () => ({ existe: true, microsoft: true })
    },
    tray: {
      set: async o => {
        anota('tray', o.toolTip);
      }
    }
  };
  window.claude = { use: async () => D };
}
