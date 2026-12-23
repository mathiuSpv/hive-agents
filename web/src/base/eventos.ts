// Formato de las líneas stream-json que emite claude, tal como llegan.

/** Entrada de una herramienta: los campos que se muestran; el resto depende de cada una. */
export interface EntradaTool {
  command?: string;
  file_path?: string;
  notebook_path?: string;
  url?: string;
  pattern?: string;
  description?: string;
  query?: string;
  prompt?: string;
  old_string?: string;
  new_string?: string;
  content?: string;
  edits?: { old_string?: string; new_string?: string }[];
  [k: string]: unknown;
}
/** Tipo de entrada en la actividad de una tarea. */
export type Marca = 'yo' | 'txt' | 'tool' | 'den' | 'fin' | 'sis';
export interface BloqueMsg {
  type: string;
  id?: string;
  name?: string;
  text?: string;
  thinking?: string;
  input?: EntradaTool;
  tool_use_id?: string;
  content?: unknown;
  is_error?: boolean;
}
interface UsoTokens {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}
interface VentanaUso {
  utilization?: number;
  resetsAt?: number;
}
export interface InfoUso {
  unifiedWindows?: { five_hour?: VentanaUso; seven_day?: VentanaUso };
}
/** Una línea de stream-json, o una marca propia de HiveAgents (type "gestos"). */
export interface Evento {
  type: string;
  subtype?: string;
  message?: { model?: string; content?: BloqueMsg[] | string; usage?: UsoTokens };
  parent_tool_use_id?: string | null;
  model?: string;
  tool_use_id?: string;
  tool_name?: string;
  result?: string;
  is_error?: boolean;
  num_turns?: number;
  duration_ms?: number;
  usage?: UsoTokens;
  rate_limit_info?: InfoUso;
  k?: Marca;
  s?: string;
  t?: number;
  _t?: number;
}

export const bloquesMsg = (o: Evento) => (Array.isArray(o.message?.content) ? o.message.content : []);
/** Es la línea que cierra el turno. */
export const isRes = (o: Evento) => o.type === 'result' || ('total_cost_usd' in o && 'duration_api_ms' in o);
