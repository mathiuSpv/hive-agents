// Recorridos completos con un claude simulado. Cada uno compara el estado final, los llamados al puente y los
// registros con lo que hacía la versión anterior a la separación en capas (tests/esperado/recorridos.json).
// ACTUALIZAR=1 vuelve a grabar lo esperado: usarlo solo cuando el cambio de comportamiento es a propósito.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import type { Page } from 'playwright-core';
import { abrir, hasta, hayNavegador } from './pagina.ts';

const ARCHIVO = join(import.meta.dirname, 'esperado', 'recorridos.json');
const esperado: Record<string, unknown> = existsSync(ARCHIVO) ? JSON.parse(readFileSync(ARCHIVO, 'utf8')) : {};
const bloque = (n: string, o: unknown) => '```' + n + '\n' + JSON.stringify(o) + '\n```';
const plan = (respuesta: string, ...acciones: object[]) => JSON.stringify({ respuesta, acciones, siguiente: 'seguí' });
const crear = (titulo: string, x: object = {}) => ({
  tipo: 'crear_tarea',
  proyecto: 'p1',
  titulo,
  detalle: 'Hacé ' + titulo,
  rol: 'general',
  iniciar: true,
  ...x
});
const base = (config: object = {}, x: object = {}) => ({
  version: 1,
  config: { orqConfirma: false, ...config },
  proyectos: [{ id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' }],
  tareas: [],
  esc: [],
  uso: null,
  ...x
});

const pedir = async (p: Page, s: string) => {
  await p.fill('#chm', s);
  await p.press('#chm', 'Enter');
};
const S = (f: string) => `(()=>{const S=JSON.parse(__archivos['~/.gestos/state.json']);return ${f}})()`;
const estadoDe = (p: Page, titulo: string, e: string) => hasta(p, S(`S.tareas.some(t=>t.titulo===${JSON.stringify(titulo)}&&t.estado==='${e}')`));
/** Deja contestar al turno del guion que tiene ese freno. */
const soltar = (p: Page, freno: string) => p.evaluate(f => void (window as any).__sueltos.add(f), freno);
const abrirTarea = (p: Page, titulo: string) => p.click(`#board .card:has(.ct:text-is("${titulo}"))`);

interface Recorrido {
  estado?: object;
  guion: object;
  pasos: (p: Page) => Promise<void>;
}
const recorridos: Record<string, Recorrido> = {
  'panel, permiso, equipo, comité y cierre': {
    guion: {
      git: ' M a.txt',
      orquestador: [
        plan('Creo la tarea', crear('Alfa', { prioridad: 'alta' })),
        '{"respuesta":"Aprobé el test","acciones":[{"tipo":"permiso","consulta":"$CONSULTA","aprobar":true}]}',
        '{"respuesta":"La cierro","acciones":[{"tipo":"hecha","tarea":"$TAREA","forzar":true}]}'
      ],
      panel: Array(3).fill(bloque('voto', { opcion: 2, respuesta: 'Usá B', motivo: 'es más simple' })),
      comite: { Seguridad: [bloque('veredicto', { aprueba: false, severidad: 'alta', hallazgos: ['a.txt:1: secreto'] })] },
      agentes: {
        Alfa: [
          bloque('escalar', { pregunta: '¿A o B?', contexto: 'c', opciones: ['A', 'B'], categoria: 'tecnica' }),
          {
            texto: 'No pude correr los tests',
            usa: [
              { name: 'Edit', input: { file_path: 'C:\\proyectos\\demo\\a.txt', old_string: 'x', new_string: 'y' } },
              { name: 'Bash', input: { command: 'npm test' }, niega: true }
            ]
          },
          'Sumo gente\n' +
            bloque('equipo', { sumar: [{ nombre: 'Tito', rol: 'tester', titulo: 'Beta', detalle: 'probá' }], mensajes: [], cerrar: [] }),
          'Integrado.\n' + bloque('equipo', { cerrar: ['Tito'] }) + '\n' + bloque('siguiente', { texto: 'Publicalo' }),
          'Saqué el secreto.'
        ],
        Beta: ['Beta lista.']
      }
    },
    pasos: async p => {
      await pedir(p, 'Hacé Alfa');
      await estadoDe(p, 'Alfa', 'hecha');
    }
  },
  'consulta crítica, respuesta desde notificaciones y mensaje': {
    guion: {
      orquestador: [plan('Va', crear('Gama', { ticket: '123', worktree: true }))],
      agentes: {
        Gama: [bloque('escalar', { pregunta: '¿Borro la tabla?', contexto: '', opciones: ['Sí', 'No'], categoria: 'datos' }), 'Listo.', 'Cambiado.']
      }
    },
    estado: base({ comite: false, autoChad: false }),
    pasos: async p => {
      await pedir(p, 'Hacé Gama');
      await hasta(p, S(`S.esc.some(x=>x.nivel==='vos')`));
      await p.click('#notb');
      await p.click('#notl [data-a=opcion][data-i="1"]');
      await p.click('#notl [data-a=responder]');
      await estadoDe(p, 'Gama', 'revisar');
      await p.keyboard.press('Escape');
      await abrirTarea(p, 'Gama');
      await p.fill('#msg', 'Cambiá algo');
      await p.press('#msg', 'Enter');
      await hasta(p, S(`S.tareas[0].turnos===3&&S.tareas[0].estado==='revisar'`));
    }
  },
  'permiso rechazado, error, reanudar, detener y quitar': {
    guion: {
      orquestador: [plan('Va', crear('Delta'))],
      agentes: {
        Delta: [
          { texto: 'Bloqueado', usa: [{ name: 'Bash', input: { command: 'git push' }, niega: true }] },
          { texto: 'explotó', error: true },
          { texto: '', cuelga: true }
        ]
      }
    },
    estado: base({ comite: false, autoChad: false }),
    pasos: async p => {
      await pedir(p, 'Hacé Delta');
      await hasta(p, S(`S.esc.some(x=>x.tipo==='permiso')`));
      await p.click('#notb');
      await p.fill('#notl input', 'todavía no');
      await p.click('#notl [data-a=rechazar]');
      await estadoDe(p, 'Delta', 'interrumpida');
      await p.keyboard.press('Escape');
      await p.click('[data-a=reanudarTodas]');
      await estadoDe(p, 'Delta', 'curso');
      await hasta(p, '__vivos.size===1');
      await abrirTarea(p, 'Delta');
      await p.click('#dwh [data-a=detener]');
      await estadoDe(p, 'Delta', 'interrumpida');
      await p.click('#dwh [data-a=quitar]');
      await p.click('#dwh [data-a=quitar]');
      await hasta(p, S('S.tareas.length===0'));
    }
  },
  'login, artifact y archivo abierto': {
    guion: {
      orquestador: [plan('Va', crear('Epsilon'))],
      agentes: {
        Epsilon: [
          bloque('login', { cuenta: 'ana@x.test', urls: ['https://login.microsoft.com'] }),
          bloque('artifact', { links: ['https://claude.ai/a/artifact/1'] }),
          'Mirá esto\n' + bloque('abrir', { rutas: ['C:\\x\\informe.html', 'mala'] })
        ]
      }
    },
    estado: base({ comite: false, autoChad: false }),
    pasos: async p => {
      await pedir(p, 'Hacé Epsilon');
      await p.click('#chl [data-a=loginListo]');
      await estadoDe(p, 'Epsilon', 'revisar');
      await hasta(p, S(`S.orqHist?.some(m=>m.archivos)`));
    }
  },
  'ephemeral, pedido de OK, decisión, proyecto y cola del chat': {
    guion: {
      orquestador: [
        {
          freno: 'primero',
          texto: plan(
          'Lo averiguo',
          { tipo: 'ephemeral', proyecto: 'p1', pedido: 'Buscá X' },
          { tipo: 'decision', proyecto: 'p1', texto: 'Usar tabs' },
          { tipo: 'agregar_proyecto', carpeta: 'C:\\proyectos\\nuevo', nombre: 'nuevo' },
          { tipo: 'pedir_ok', que: 'Pushear', como: 'git push' },
          { tipo: 'inventada' }
          )
        },
        { freno: 'encolado', texto: plan('Respondo lo encolado') },
        plan('Pusheado')
      ],
      ephemeral: [{ freno: 'ephemeral', texto: 'X está en **y**' }]
    },
    estado: base({ comite: false }),
    pasos: async p => {
      await pedir(p, 'Averiguá X');
      await pedir(p, 'Y otra cosa');
      await hasta(p, S(`S.orqHist?.some(m=>m.cola)`));
      await soltar(p, 'primero');
      // El segundo turno y la ephemeral corren a la vez; primero termina la ephemeral.
      await hasta(p, `__vivos.size===2&&__registro.filter(r=>r[0]==='spawn').length===3`);
      await soltar(p, 'ephemeral');
      await hasta(p, S(`S.efimeras?.[0]?.estado==='revisar'`));
      await soltar(p, 'encolado');
      await hasta(p, S(`S.orqHist?.some(m=>m.texto==='Respondo lo encolado')`));
      await p.click('#notb');
      await p.click('#notl [data-a=okSi]');
      await hasta(p, S(`S.orqHist?.some(m=>m.texto==='Pusheado')`));
    }
  },
  'plan con confirmación, prioridades, límite en paralelo y ajustes': {
    guion: {
      orquestador: [plan('Propongo', crear('Uno', { prioridad: 'baja' }), crear('Dos', { prioridad: 'alta' }))],
      agentes: { Uno: ['Uno listo'], Dos: ['Dos listo'] }
    },
    estado: base({ orqConfirma: true, maxPar: 1, comite: false, autoChad: false }),
    pasos: async p => {
      await pedir(p, 'Dos cosas');
      await p.click('#chl [data-a=oqEjecutar]');
      await estadoDe(p, 'Uno', 'revisar');
      await p.click('[data-a=ajustes]');
      await p.fill('#a-max', '3');
      await p.click('[data-a=ajTab][data-id=com]');
      await p.check('.a-sec[value=tests]');
      await p.click('#dlgf .pri');
      await hasta(p, S('S.config.maxPar===3'));
      await abrirTarea(p, 'Dos');
      await p.click('#dwh [data-a=hecha]');
      await estadoDe(p, 'Dos', 'hecha');
    }
  },
  'retomar un estado guardado a mitad de trabajo': {
    guion: { agentes: {} },
    estado: base(
      {},
      {
        tareas: [
          { id: 'aaaaaaaa-1', titulo: 'Vieja', detalle: '', proyectoId: 'p1', rol: 'general', estado: 'curso', sesion: 's', creada: 1, act: 1 },
          {
            id: 'bbbbbbbb-1',
            titulo: 'En comité',
            detalle: '',
            proyectoId: 'p1',
            rol: 'general',
            estado: 'esperando',
            sesion: 's2',
            creada: 1,
            act: 1,
            comite: { estado: 'revisando', ronda: 1, votos: [] }
          }
        ],
        okOrq: [{ id: 'o', que: 'viejo', como: '', estado: 'abierta', t: 5 }]
      }
    ),
    pasos: async p => {
      await hasta(p, S(`S.tareas[0].estado==='interrumpida'`));
    }
  }
};

// Los textos largos se guardan como largo y huella para que el archivo se pueda leer.
const corto = (v: unknown): unknown =>
  typeof v === 'string'
    ? v.length > 600
      ? `«${v.length}:${createHash('sha1').update(v).digest('hex').slice(0, 12)}» ${v.slice(0, 80)}`
      : v
    : Array.isArray(v)
      ? v.map(corto)
      : v && typeof v === 'object'
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, corto(x)]))
        : v;
const COLATERAL = new Set(['tray', 'mkdir', 'ventanaChat']);

for (const [nombre, r] of Object.entries(recorridos))
  test(nombre, { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 }, async () => {
    const { page: p, errores, cerrar } = await abrir({ estado: r.estado ?? base(), guion: r.guion });
    try {
      await hasta(p, `!!__archivos['~/.gestos/state.json']&&__registro.some(r=>r[0]==='writeFile'&&r[1].includes('mcp-chad'))`);
      await r.pasos(p);
      await p.waitForTimeout(1600);
      const crudo = await p.evaluate(() => {
        const w = window as any;
        return {
          estado: JSON.parse(w.__archivos['~/.gestos/state.json']),
          registro: w.__registro as unknown[][],
          logs: Object.fromEntries(
            Object.entries(w.__archivos)
              .filter(([k]) => k.includes('/logs/'))
              .map(([k, v]) => [k, String(v).trim().split('\n')])
          )
        };
      });
      if (process.env.VOLCAR) writeFileSync(join(process.env.VOLCAR, nombre.slice(0, 12) + '.json'), JSON.stringify(crudo, null, 1));
      const real = corto({ ...crudo, registro: crudo.registro.filter(x => !COLATERAL.has(String(x[0]))) });
      assert.deepEqual(errores, []);
      if (process.env.ACTUALIZAR) {
        esperado[nombre] = real;
        writeFileSync(ARCHIVO, JSON.stringify(esperado, null, 1) + '\n');
      } else assert.deepEqual(real, esperado[nombre]);
    } finally {
      await cerrar();
    }
  });

test(
  'al elegir Salir se guarda el último cambio sin esperar',
  { skip: !hayNavegador && 'falta el navegador de prueba', timeout: 60000 },
  async () => {
    const { page: p, errores, cerrar } = await abrir({ estado: base() });
    try {
      await hasta(p, `!!__archivos['~/.gestos/state.json']&&!!window.__alSalir`);
      await p.waitForTimeout(600);
      const r = await p.evaluate(async () => {
        const w = window as any;
        delete w.__archivos['~/.gestos/state.json'];
        document.body.insertAdjacentHTML('beforeend', '<button id="prueba" data-a="reanudar" data-id="nadie"></button>');
        document.getElementById('prueba')!.click();
      await new Promise(r => setTimeout(r, 20));
        const antes = '~/.gestos/state.json' in w.__archivos;
        await w.__alSalir();
        return [antes, '~/.gestos/state.json' in w.__archivos];
      });
      assert.deepEqual(r, [false, true]);
      assert.deepEqual(errores, []);
    } finally {
      await cerrar();
    }
  }
);
