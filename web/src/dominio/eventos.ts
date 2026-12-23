// Lectura de los eventos stream-json de claude: de cada línea salen las entradas que muestra el detalle de la tarea.
import { isRes, type BloqueMsg, type EntradaTool, type Evento } from '../base/eventos.ts';
import { dur } from '../base/tiempo.ts';
import { RE_FUERA } from './constantes.ts';
import type { Contexto, Entrada, Item } from './tipos.ts';

export type Categoria = 'edit' | 'read' | 'cmd' | 'search' | 'agent' | 'web' | 'mcp' | 'other';

export const sinNotas = (s: unknown) => String(s || '').replace(/\n*\((?:HiveAgents|AgentHive|GestOS)\) Sesiones de navegador[\s\S]*$/, '');
export const descItem = (i: Item) =>
  `${i.tool}: ${i.input?.command || i.input?.file_path || i.input?.url || JSON.stringify(i.input || {}).slice(0, 200)}`;
export const regla = (i: Item) => ((i.tool === 'Bash' || i.tool === 'PowerShell') && i.input?.command ? `${i.tool}(${i.input.command})` : i.tool);
export function cat(n = ''): Categoria {
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(n)) return 'edit';
  if (/^(Read|NotebookRead)$/.test(n)) return 'read';
  if (/^(Bash|PowerShell)$/.test(n)) return 'cmd';
  if (/^(Grep|Glob|ToolSearch|LS)$/.test(n)) return 'search';
  if (/^(Task|Agent)$/.test(n)) return 'agent';
  if (/^Web/.test(n)) return 'web';
  if (n.startsWith('mcp__')) return 'mcp';
  return 'other';
}
export function resTool(b: { name?: string; input?: EntradaTool }) {
  const i = b.input || {};
  const v = i.command || i.file_path || i.pattern || i.description || i.url || i.query || '';
  return (b.name || '?') + (v ? ': ' + String(v).replace(/\s+/g, ' ').slice(0, 220) : '');
}
export function recortar<T>(i: T): T {
  if (!i || typeof i !== 'object') return i;
  if (Array.isArray(i)) return i.slice(0, 20).map(recortar) as T;
  const o: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(i)) o[k] = typeof v === 'string' && v.length > 6000 ? v.slice(0, 6000) + '\n…' : recortar(v);
  return o as T;
}
export const textoRes = (c: unknown): string =>
  typeof c === 'string'
    ? c
    : Array.isArray(c)
      ? c.map((b: BloqueMsg) => (b.type === 'text' ? b.text : b.type === 'image' ? '[imagen]' : '')).join('\n')
      : '';
export function entradas(o: Evento, cx: Contexto): Entrada[] {
  const r: Entrada[] = [],
    t = o._t || o.t || null;
  if (o.type === 'gestos') r.push({ k: o.k!, s: o.k === 'yo' ? sinNotas(o.s) : o.s!, t });
  else if (o.type === 'assistant')
    for (const b of (o.message?.content || []) as BloqueMsg[]) {
      if (b.type === 'tool_use') cx.tools[b.id!] = b;
      if (o.parent_tool_use_id) continue;
      if (b.type === 'text' && b.text?.trim()) r.push({ k: 'txt', s: b.text.trim(), t });
      else if (b.type === 'tool_use') {
        const e: Entrada = { k: 'tool', id: b.id, tool: b.name, input: recortar(b.input), s: resTool(b), t };
        cx.by[b.id!] = e;
        r.push(e);
      }
    }
  else if (o.type === 'user' && Array.isArray(o.message?.content)) {
    for (const b of o.message!.content as BloqueMsg[])
      if (b.type === 'tool_result') {
        const e = cx.by[b.tool_use_id!];
        if (e) {
          e.out = textoRes(b.content).slice(0, 4000);
          e.err = !!b.is_error;
        }
      }
  } else if (o.type === 'system' && o.subtype === 'permission_denied')
    r.push({ k: 'den', s: resTool(cx.tools[o.tool_use_id!] || { name: o.tool_name }), t });
  else if (isRes(o))
    r.push({
      k: 'fin',
      s: `Fin del turno${o.is_error ? ' con error' : ''}${o.num_turns ? `, ${o.num_turns} pasos` : ''}${o.duration_ms ? `, ${dur(o.duration_ms)}` : ''}`,
      t
    });
  return r;
}
export const permLocal = (i: Item) =>
  ['Read', 'Edit', 'Write', 'MultiEdit', 'Glob', 'Grep', 'NotebookEdit', 'TodoWrite'].includes(i.tool) ||
  ((i.tool === 'Bash' || i.tool === 'PowerShell') && !RE_FUERA.test(i.input?.command || ''));
