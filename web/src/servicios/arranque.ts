// Carga del estado guardado y tareas periódicas.
import { emitir, oir } from '../base/bus.ts';
import { DIR } from '../base/constantes.ts';
import { retomarEfimeras } from '../dominio/efimeras.ts';
import { S, base, home, ponerEstado, ponerHome, roles, vivos } from '../dominio/estado.ts';
import { nombrar } from '../dominio/tareas.ts';
import type { InfoUso } from '../base/eventos.ts';
import type { Consulta, Estado } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { leerEstado, volcarRegistros } from '../puente/persistencia.ts';
import { vigilar } from './agentes.ts';
import { panel } from './consultas.ts';
import { guardar, idxSync } from './guardado.ts';
import { mcpEmp } from './mcp.ts';
import { alOrquestador, drenarCola, orq, triar, vencerOks } from './orquestador.ts';
import { planificar } from './planificador.ts';
import { vigiaLogin } from './sesiones.ts';

// Lo que piden unos servicios y hacen otros que dependen de ellos.
oir('planificar', planificar);
oir('triar', triar);
oir('alOrquestador', alOrquestador);

async function cargarRoles() {
  roles.length = 0;
  try {
    for (const e of await D.fs.readdir('~/.claude/agents'))
      if (e.isFile && e.name.endsWith('.md')) {
        const s = await D.fs.readFile(`~/.claude/agents/${e.name}`, 'utf8').catch(() => '');
        roles.push({ n: /^name:\s*(.+)$/m.exec(s)?.[1]?.trim() || e.name.slice(0, -3), d: /^description:\s*(.+)$/m.exec(s)?.[1]?.trim() || '' });
      }
  } catch {}
}
export async function cargarTodo() {
  vivos.clear();
  ponerHome(await D.os.homedir());
  await D.fs.mkdir(`${DIR}/logs`, { recursive: true }).catch(() => {});
  ponerEstado(base());
  const g = await leerEstado();
  if (g.datos) {
    const d = g.datos as Partial<Estado>;
    ponerEstado({ ...base(), ...d, config: { ...base().config, ...d.config } });
  }
  if (g.ilegible) emitir('mensaje', 'El estado guardado no se pudo leer; quedó una copia .bak en ~/.gestos.');
  for (const t of S.tareas) if (t.estado === 'curso') t.estado = 'interrumpida';
  retomarEfimeras();
  for (const t of S.tareas)
    if (t.comite?.estado === 'revisando') {
      t.comite.estado = 'cortado';
      t.estado = 'revisar';
    }
  for (const t of S.tareas) if (!t.nombre && t.estado !== 'hecha') t.nombre = nombrar();
  for (const L of S.logins || []) if (L.estado === 'abierta') vigiaLogin(L);
  setTimeout(() => {
    drenarCola();
    triar();
  }, 1500);
  for (const x of S.esc) {
    x.enRuta = false;
    if (x.estado === 'abierta' && x.nivel === 'panel') setTimeout(() => panel(x as Consulta), 2500);
  }
  emitir('estadoCargado');
  await cargarRoles();
  if (!S.uso?.r5)
    D.idx
      ?.uso?.()
      .then(i => {
        const w = (i as InfoUso | null)?.unifiedWindows;
        if (!w) return;
        S.uso = Object.assign({}, S.uso || {}, {
          r5: w.five_hour?.resetsAt ? w.five_hour.resetsAt * 1000 : null,
          r7: w.seven_day?.resetsAt ? w.seven_day.resetsAt * 1000 : null
        });
        if (S.uso.h5 == null) {
          S.uso.h5 = w.five_hour?.utilization;
          S.uso.d7 = w.seven_day?.utilization;
        }
        guardar();
        emitir('tablero');
      })
      .catch(() => {});
  {
    let n = 0;
    for (const t of S.tareas)
      if (!/^Agent-[A-Z0-9]{3}$/.test(t.nombre || '')) {
        t.nombre = nombrar();
        n++;
      }
    if (n) guardar();
  }
  setTimeout(() => idxSync(true), 3000);
  orq.mcp = await mcpEmp({ id: 'chad', path: home }).catch(() => null);
  setInterval(volcarRegistros, 800);
  setInterval(() => emitir('tablero'), 30000);
  setInterval(vigilar, 30000);
  vencerOks();
  setInterval(vencerOks, 10 * 60e3);
  setInterval(planificar, 60000);
}
