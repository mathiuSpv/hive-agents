// Carga del estado guardado y tareas periódicas.
import { emitir, oir } from '../base/bus.ts';
import { DIR } from '../base/constantes.ts';
import { retomarEfimeras } from '../dominio/efimeras.ts';
import { S, base, ponerEstado, ponerHome, vivos } from '../dominio/estado.ts';
import { vaciarRoles } from '../dominio/roles.ts';
import { nombrar, retomarTareas } from '../dominio/tareas.ts';
import type { InfoUso } from '../base/eventos.ts';
import type { Consulta, Estado } from '../dominio/tipos.ts';
import { D } from '../puente/escritorio.ts';
import { leerEstado, volcarRegistros } from '../puente/persistencia.ts';
import { vigilar } from './agentes.ts';
import { panel } from './consultas.ts';
import { cargarRoles, enUso, prepararEntornos, resolverDudoso } from './entornos.ts';
import { cargarRevisores } from './revisores.ts';
import { guardar, idxSync } from './guardado.ts';
import { alOrquestador, drenarCola, prepararOrq, triar, vencerOks } from './orquestador.ts';
import { planificar } from './planificador.ts';
import { vigiaLogin } from './sesiones.ts';

// Lo que piden unos servicios y hacen otros que dependen de ellos.
oir('planificar', planificar);
oir('triar', triar);
oir('alOrquestador', alOrquestador);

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
  // Antes de esperar a WSL: en ese rato la persona ya puede arrancar cosas, y esas no hay que cortarlas.
  retomarTareas();
  retomarEfimeras();
  for (const t of S.tareas)
    if (t.comite?.estado === 'revisando') {
      t.comite.estado = 'cortado';
      t.estado = 'revisar';
    }
  await prepararEntornos();
  for (const t of S.tareas) resolverDudoso(t);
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
  vaciarRoles();
  await cargarRoles('windows');
  // Los de WSL pueden tener que esperar a que arranque la distro.
  for (const e of enUso()) if (e !== 'windows') cargarRoles(e).then(() => emitir('todo'));
  // Los revisores del comité de la persona, para Ajustes: cada revisión vuelve a leer los de su proyecto.
  cargarRevisores().then(() => emitir('todo'));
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
  await prepararOrq();
  setInterval(volcarRegistros, 800);
  setInterval(() => emitir('tablero'), 30000);
  setInterval(vigilar, 30000);
  vencerOks();
  setInterval(vencerOks, 10 * 60e3);
  setInterval(planificar, 60000);
}
