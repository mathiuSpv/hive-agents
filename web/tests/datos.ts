// Estado de ejemplo con un caso de cada cosa que se dibuja.
import { AHORA } from './pagina.ts';

const id = (p: string) => `${p}00000-0000-4000-8000-000000000001`;
const t = (p: string, estado: string, titulo: string, x: object = {}) => ({
  id: id(p),
  nombre: `Agent-${p.toUpperCase()}`,
  titulo,
  detalle: `Pedido **${titulo}**\n\n- uno\n- dos\n\n\`codigo\``,
  proyectoId: 'p1',
  rol: 'general',
  ticket: '',
  estado,
  creada: AHORA - 36e5,
  act: AHORA - 6e5,
  colaT: AHORA - 36e5,
  usarWt: false,
  modelo: '',
  prio: 'normal',
  ...x
});
export const ids = {
  nueva: id('a2b'),
  revisar: id('b3c'),
  hecha: id('c4d'),
  esperando: id('d5e'),
  curso: id('e6f'),
  permiso: id('f7a'),
  jefe: id('a8b'),
  hijo: id('b9c'),
  comite: id('c2d')
};
export const estado = () => ({
  version: 1,
  config: { vigilar: true, orqConfirma: true, criticas: { cats: ['prd', 'datos'], re: 'factura' } },
  proyectos: [
    { id: 'p1', nombre: 'demo', path: 'C:\\proyectos\\demo' },
    { id: 'p2', nombre: 'otro', path: 'C:\\proyectos\\otro' }
  ],
  tareas: [
    t('a2b', 'nueva', 'Tarea nueva', { prio: 'alta', ticket: '1234' }),
    t('b3c', 'revisar', 'Tarea para revisar', {
      sesion: 's2',
      final: 'listo',
      rol: 'revisor',
      modelo: 'opus',
      modeloReal: 'claude-x',
      met: { turnos: 3, durMs: 9e6, tokIn: 12345, tokOut: 678 },
      sugerencia: 'Agregá tests'
    }),
    t('c4d', 'hecha', 'Tarea hecha', { proyectoId: 'p2' }),
    t('d5e', 'esperando', 'Tarea esperando', { sesion: 's4' }),
    t('e6f', 'curso', 'Tarea en curso', { sesion: 's5', prio: 'baja' }),
    t('f7a', 'esperando', 'Tarea con permiso', { sesion: 's6' }),
    t('a8b', 'esperando', 'Responsable', { sesion: 's7' }),
    t('b9c', 'interrumpida', 'Ayudante', { sesion: 's8', jefeId: id('a8b'), error: 'Se cortó <b>mal</b>', rol: 'tester' }),
    t('c2d', 'revisar', 'Con comité', {
      sesion: 's9',
      worktree: 'C:\\proyectos\\demo.wt\\1',
      rama: 'feature/1',
      comite: {
        estado: 'rechazado',
        ronda: 2,
        votos: [
          { sector: 'seguridad', modelo: 'sonnet', aprueba: false, severidad: 'alta', hallazgos: ['a.ts:1: <x>'] },
          { sector: 'calidad', modelo: 'sonnet', aprueba: true, severidad: 'baja', hallazgos: [] }
        ]
      }
    })
  ],
  esc: [
    {
      id: 'x1aaaaaa',
      tareaId: id('d5e'),
      tipo: 'consulta',
      nivel: 'vos',
      estado: 'abierta',
      pregunta: '¿A o **B**?',
      contexto: 'ctx `x`',
      opciones: ['A', 'B'],
      trail: [{ nivel: 'panel', decision: 'escalar', motivo: 'no hubo unanimidad' }],
      votos: [
        { rol: 'revisor', modelo: 'opus', voto: 'A', motivo: 'porque sí' },
        { rol: 'implementador', modelo: 'sonnet', voto: null, motivo: '' }
      ],
      creada: AHORA - 5e5
    },
    {
      id: 'x2bbbbbb',
      tareaId: id('f7a'),
      tipo: 'permiso',
      nivel: 'vos',
      estado: 'abierta',
      items: [{ tool: 'Bash', input: { command: 'git push' } }],
      texto: 'Necesito pushear',
      opciones: [],
      trail: [],
      creada: AHORA - 4e5
    },
    {
      id: 'x3cccccc',
      tareaId: id('b3c'),
      tipo: 'consulta',
      nivel: 'vos',
      estado: 'resuelta',
      pregunta: '¿Sigo?',
      contexto: '',
      opciones: [],
      trail: [],
      respuesta: 'sí',
      por: 'la persona',
      creada: AHORA - 9e5,
      cerrada: AHORA - 8e5
    }
  ],
  orqHist: [
    { id: 'm1', rol: 'vos', texto: 'hola', t: AHORA - 9e5 },
    {
      id: 'm2',
      rol: 'orq',
      texto: '**Hola**\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n1. uno\n2. dos\n\n```\ncodigo <x>\n```',
      acciones: [],
      estado: 'info',
      t: AHORA - 8e5,
      traza: [
        { k: 'tool', s: 'Bash: ls' },
        { k: 'pen', s: 'pienso' }
      ]
    },
    { id: 'm3', rol: 'vos', texto: 'dale', cita: 'uno', t: AHORA - 7e5 },
    {
      id: 'm4',
      rol: 'orq',
      texto: 'Propongo esto',
      acciones: [
        { tipo: 'crear_tarea', proyecto: 'p1', titulo: 'X', detalle: 'y', rol: 'general', iniciar: true },
        { tipo: 'hecha', tarea: id('b3c') }
      ],
      estado: 'propuesta',
      t: AHORA - 6e5
    },
    { id: 'm5', rol: 'orq', texto: 'Login', acciones: [], estado: 'info', login: 'l1', t: AHORA - 5e5 },
    {
      id: 'm6',
      rol: 'orq',
      texto: 'Te abrí esto',
      acciones: [],
      estado: 'info',
      archivos: ['C:\\x\\informe.html'],
      tareaId: id('b3c'),
      t: AHORA - 4e5
    }
  ],
  okOrq: [{ id: 'o1', que: 'Pushear', como: 'git push', estado: 'abierta', t: AHORA - 1e5 }],
  logins: [
    {
      id: 'l1',
      perfil: 'C:\\Users\\demo\\.gestos\\sesiones\\ana',
      urls: ['https://x.test'],
      cuenta: 'ana',
      nav: 'msedge',
      sesion: 'ana',
      tareas: [],
      estado: 'hecha',
      como: 'me avisaste',
      creada: AHORA - 6e5
    }
  ],
  cuentas: [{ cuenta: 'ana', slug: 'ana', estado: 'ok', desde: AHORA - 6e5 }],
  decisiones: { p1: [{ t: AHORA - 5e5, txt: 'Usar tabs' }] },
  uso: { h5: 0.42, d7: 0.8, r5: AHORA + 36e5, r7: AHORA + 36e6 }
});
const j = (o: object) => JSON.stringify({ ...o, _t: AHORA - 5e5 });
export const registros = {
  [`~/.gestos/logs/${ids.revisar}.jsonl`]: [
    j({ type: 'gestos', k: 'yo', s: 'Tarea: revisar\n\n' + 'texto largo '.repeat(50), t: AHORA - 6e5 }),
    j({
      type: 'assistant',
      message: {
        content: [
          { type: 'text', text: 'Miro el **código**' },
          { type: 'tool_use', id: 'a', name: 'Read', input: { file_path: 'C:\\proyectos\\demo\\src\\a.ts' } }
        ]
      }
    }),
    j({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'tool_use',
            id: 'b',
            name: 'Edit',
            input: { file_path: 'C:\\proyectos\\demo\\src\\a.ts', old_string: 'uno', new_string: 'dos <x>' }
          }
        ]
      }
    }),
    j({
      type: 'assistant',
      message: {
        content: [
          { type: 'tool_use', id: 'c', name: 'Bash', input: { command: 'npm test' } },
          { type: 'tool_use', id: 'd', name: 'mcp__x__y', input: { q: 1 } }
        ]
      }
    }),
    j({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'c', content: 'falló', is_error: true }] } }),
    j({ type: 'system', subtype: 'permission_denied', tool_use_id: 'c', tool_name: 'Bash' }),
    j({
      type: 'assistant',
      message: {
        content: [
          {
            type: 'text',
            text: 'Necesito algo\n\n```escalar\n{"pregunta":"¿Sigo?","contexto":"c","opciones":["sí","no"],"categoria":"tecnica"}\n```'
          }
        ]
      }
    }),
    j({ type: 'result', result: 'x', num_turns: 4, duration_ms: 120000, total_cost_usd: 0, duration_api_ms: 1 })
  ].join('\n')
};
