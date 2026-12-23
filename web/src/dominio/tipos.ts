// Tipos del estado que se guarda en ~/.gestos/state.json y de lo que se muestra de cada tarea.
// Los campos opcionales pueden faltar: el estado guardado por versiones anteriores se carga tal cual.
import type { BloqueMsg, EntradaTool, Marca } from '../base/eventos.ts';

export type Modelo = 'sonnet' | 'opus' | 'haiku' | 'fable';
export type EstadoTarea = 'nueva' | 'encola' | 'curso' | 'esperando' | 'revisar' | 'interrumpida' | 'hecha';
export type Columna = 'porhacer' | 'trabajando' | 'revisar' | 'hecha';
export type Prioridad = 'alta' | 'normal' | 'baja';
export type Nivel = 'jefe' | 'panel' | 'chad' | 'vos' | 'gestos';
export type Categoria = 'prd' | 'datos' | 'credenciales' | 'publicar' | 'alcance' | 'plata' | 'tecnica' | 'dato';
/** Dónde corren claude y git. */
/** 'windows' es el sistema donde corre HiveAgents, también si es Linux: es el valor que ya estaba guardado. */
export type IdEntorno = 'windows' | `wsl:${string}`;
/** El name de un revisor del comité: los de fábrica (seguridad, calidad, funcional, tests, rendimiento, datos) o los que sume la persona. */
export type Sector = string;

export interface Tarea {
  id: string;
  nombre?: string;
  alias?: string;
  titulo: string;
  detalle: string;
  proyectoId: string;
  rol: string;
  ticket?: string;
  modelo?: Modelo | '';
  prio?: Prioridad;
  estado: EstadoTarea;
  creada: number;
  act: number;
  colaT?: number;
  origen?: 'orquestador' | 'equipo';
  jefeId?: string;
  usarWt?: boolean;
  worktree?: string | null;
  rama?: string | null;
  /** Pidió worktree pero la carpeta del proyecto no es un repo: la rama que se le sugiere al agente para el suyo. */
  wtAgente?: string;
  sesion?: string | null;
  /** Dónde está la sesión. Falta si arrancó antes de que los proyectos tuvieran entorno. */
  entorno?: IdEntorno;
  modeloReal?: string;
  cuenta?: string;
  mensaje?: string | null;
  sugerencia?: string | null;
  error?: string | null;
  final?: string;
  /** Permisos aprobados para el próximo turno. */
  permisosTurno?: string[];
  /** Las novedades que ya están en mensaje. */
  novedades?: Aviso[];
  /** Lo que se mandó en un arranque, hasta saber que el agente lo recibió. */
  sinLeer?: Envio;
  /** Un envío que se cortó sin saberlo: hay que mirar en la sesión de claude si llegó. */
  dudoso?: Envio;
  turnos?: number;
  met?: Metricas;
  comite?: Comite | null;
  bandeja?: Aviso[];
  /** Por qué no arranca aunque esté en la cola. loop: espera la hora de la próxima vuelta. */
  frena?: 'uso' | 'max' | 'loop';
  /** Se repite hasta cumplir una condición. Falta en las tareas comunes. */
  loop?: Loop;
  /** Es un workflow: no trabaja ella, sino sus pasos, que son tareas con jefeId. Falta en las tareas comunes. */
  flujo?: Flujo;
  cierre?: boolean;
  porChad?: boolean;
  revAuto?: number;
  sinComite?: boolean;
  /**
   * El commit del proyecto cuando arrancó por primera vez, antes de que su agente pudiera tocar nada; '-' si no había (sin repo, sin
   * commits o git no respondió). Solo en la tarea que revisa el comité: la de más arriba de su equipo o el contenedor del workflow.
   */
  revBase?: string;
  /** Los revisores del proyecto en ese commit, copiados en ese momento: el comité usa esta copia, que la tarea no puede cambiar. */
  revProy?: ArchivoRevisor[];
  /** Solo en memoria: al guardar se descarta lo que empieza con "_". */
  _det?: boolean;
  _trabada?: string;
  /** Al terminar de cortarse queda hecha: su equipo ya no la necesita. */
  _cerrar?: boolean;
  /** La puso en la cola su workflow y todavía no arrancó: si el workflow se frena, no arranca. */
  _recien?: boolean;
  /** Se cortó su loop: al terminar de detenerse queda para revisar. */
  _cortado?: boolean;
}
/** Una vuelta va desde que arranca hasta que el agente cierra sin nada pendiente: puede llevar varios turnos. */
export interface Loop {
  /** La condición para terminar. */
  hasta: string;
  ritmo: 'seguido' | 'intervalo';
  /** Minutos desde que termina una vuelta hasta que empieza la otra. Solo con intervalo. */
  cadaMin?: number;
  /** Máximo de vueltas. */
  max: number;
  estado: 'activo' | 'pausado' | 'terminado';
  /** Por qué se pausó o terminó. */
  motivo?: string;
  /** La última que arrancó. Si es mayor que las que hay en hist, está en curso. */
  vuelta: number;
  /** Cuándo arranca la próxima. */
  proxima?: number;
  /** Vueltas seguidas sin avance, y con error o sin cerrar bien. */
  sinAvance: number;
  fallas: number;
  /** Lo que la última vuelta le dejó a la siguiente. */
  notas?: string;
  /** Lo que la persona aprobó para todas las vueltas: reglas con el comando exacto. */
  permisos?: string[];
  /** Lo aprobado para la vuelta en curso. */
  deVuelta?: string[];
  /** Lo que le escribieron y todavía no recibió: está en el mensaje de la tarea, quizás mezclado con avisos automáticos. */
  escrito?: string;
  /** Lo que ya recibió en la vuelta en curso. Si falla, va en la que sigue. */
  dicho?: string;
  /** Lo que esperaba salir cuando la persona detuvo la vuelta. Si escribe otra cosa, la reemplaza. */
  cancelado?: { mensaje: string; escrito: string };
  /** La sesión de la última vuelta que llegó a empezar. Al terminar, la tarea sigue ahí. */
  previa?: string;
  hist: Vuelta[];
}
export interface Vuelta {
  n: number;
  /** Cuándo terminó. */
  t: number;
  durMs: number;
  tokIn: number;
  tokOut: number;
  avance: boolean;
  evidencia: string;
}
/** Un paso como está en el plan que se aprueba. */
export interface PasoPlan {
  id: string;
  titulo: string;
  detalle: string;
  rol: string;
  modelo?: Modelo;
  /** Si no, corre sin las herramientas de edición y puede ir a la par de otros. */
  escribe: boolean;
  depende: string[];
  /** Revisa ese otro paso y cierra con un veredicto. */
  verifica?: string;
}
export interface PasoFlujo extends PasoPlan {
  /** curso: desde que se lo pone en la cola hasta que cierra, también si espera una respuesta o quedó detenido. */
  estado: 'pendiente' | 'curso' | 'listo' | 'fallo';
  /** La tarea que lo hace. Falta hasta que arranca por primera vez. */
  tareaId?: string;
  /** En una verificación, cuántas veces seguidas rechazó. */
  rechazos: number;
  /** Lo que informó al terminar: lo reciben los que dependen de él. */
  resultado?: string;
}
export interface Flujo {
  /** detenido: falló un paso y hay que decidir. pausado: lo frenó la persona o se cerró la app. En los dos, lo que está trabajando termina. */
  estado: 'activo' | 'pausado' | 'detenido' | 'terminado';
  motivo?: string;
  pasos: PasoFlujo[];
}
/** Un plan guardado para volver a usarlo, en cualquier proyecto. */
export interface Plantilla {
  id: string;
  nombre: string;
  objetivo: string;
  pasos: PasoPlan[];
}
/** Lo que hay que devolverle a la tarea si el envío no llegó, y con qué buscarlo en la sesión. */
export interface Envio extends Pick<Tarea, 'mensaje' | 'permisosTurno' | 'novedades'> {
  nueva: boolean;
  /** Falta en lo que guardaron versiones anteriores. desde: cuántos bytes tenía la sesión antes de mandarlo. */
  buscar?: { sesion: string; texto: string; desde: number };
  /** El largo del detalle que se mandó: lo que sigue se sumó después. */
  largo?: number;
  /** En un loop, la parte del mensaje que escribió alguien. */
  escrito?: string;
}
interface Metricas {
  turnos?: number;
  durMs?: number;
  tokIn?: number;
  tokOut?: number;
}
export interface Aviso {
  k: 'msg' | 'fin' | 'consulta';
  s: string;
  t: number;
  /** Los permisos que anuncia: valen solo en el turno que lo entrega. */
  permisos?: string[];
}
export type EstadoComite = 'revisando' | 'aprobado' | 'cambios' | 'rechazado' | 'sin cambios' | 'cortado';
export interface Comite {
  estado: EstadoComite;
  ronda: number;
  votos: VotoComite[];
}
export interface ArchivoRevisor {
  /** Nombre del .md dentro de la carpeta de revisores del proyecto. */
  name: string;
  texto: string;
}
export interface VotoComite {
  sector: Sector;
  modelo: Modelo;
  aprueba: boolean | null;
  severidad: 'alta' | 'media' | 'baja';
  hallazgos: string[];
}

interface EscalacionBase {
  id: string;
  tareaId: string;
  estado: 'abierta' | 'resuelta';
  nivel: Nivel;
  con?: string | null;
  creada: number;
  cerrada?: number;
  trail: Paso[];
  respuesta?: string;
  por?: string;
  enRuta?: boolean;
  critica?: string;
  votos?: VotoPanel[];
}
interface Paso {
  nivel: Nivel;
  quien?: string;
  decision: 'responder' | 'escalar';
  motivo?: string;
  respuesta?: string;
}
export interface Permiso extends EscalacionBase {
  tipo: 'permiso';
  items: Item[];
  texto: string;
  /** Cuántas acciones hizo el agente después del bloqueo, sin contar lecturas: pudo resolverlo por otra vía. */
  siguio?: number;
}
export interface Consulta extends EscalacionBase {
  tipo: 'consulta';
  pregunta: string;
  contexto: string;
  opciones: string[];
  categoria?: Categoria | '';
}
export type Escalacion = Permiso | Consulta;
export interface VotoPanel {
  rol: string;
  modelo: Modelo;
  voto: string | null;
  k?: number | null;
  respuesta?: string;
  motivo: string;
}

export interface Config {
  /** El claude de Windows. Vacío: el que encuentra la app. */
  claude: string;
  /** Entorno del Orquestador y de lo que no es de un proyecto. Vacío: Windows. */
  entorno?: IdEntorno;
  mEmp: Modelo;
  mPm: Modelo;
  modo: 'default' | 'acceptEdits' | 'auto' | 'plan' | 'skip';
  permisos: string;
  orqConfirma: boolean;
  maxPar?: number;
  vigilar?: boolean;
  autoChad?: boolean;
  panel?: boolean;
  panelMods?: string;
  panelTope?: number;
  comite?: boolean;
  comiteSec?: Sector[];
  comiteMod?: Modelo;
  /** Rondas de cambios antes de pasarle a la persona un trabajo que el comité sigue rechazando. */
  comiteRondas?: number;
  /** Cuántos revisores como mucho por tarea. */
  comiteMax?: number;
  criticas?: { cats: Categoria[]; re: string };
  tema?: 'claro' | 'oscuro' | 'sistema';
  cuentaDef?: string;
  chatFr?: number;
  chatAparte?: boolean;
}
export interface Proyecto {
  id: string;
  nombre: string;
  /** Como la escribe el sistema de HiveAgents, también si está en WSL. */
  path: string;
  /** Falta solo hasta que se lo detecta, al abrir un estado guardado por una versión anterior. */
  entorno?: IdEntorno;
}
/** Uso del plan: fracción consumida de las ventanas de 5 horas y 7 días, y cuándo se reinician. */
interface Uso {
  h5?: number;
  d7?: number;
  r5?: number | null;
  r7?: number | null;
  t?: number;
}
/** Una acción recibida antes de saber si su tipo existe; así queda guardada en el chat. */
export type AccionGuardada = { tipo: string; tarea?: unknown };
export interface Mensaje {
  id: string;
  rol: 'vos' | 'orq';
  texto: string;
  t: number;
  estado?: 'propuesta' | 'ejecutando' | 'ejecutada' | 'descartada' | 'info' | 'error';
  acciones?: AccionGuardada[];
  resultados?: string[];
  traza?: PasoOrq[];
  dur?: number;
  cita?: string;
  citaEsc?: string | null;
  /** Mensaje del Orquestador al que responde la persona. */
  citaId?: string;
  cola?: boolean;
  esc?: string;
  login?: string;
  archivos?: string[];
  tareaId?: string;
  tareas?: string[];
  /** No lo escribió la persona ni es la respuesta a algo que ella escribió. */
  auto?: boolean;
  /** Ephemeral task de la que avisa. */
  efi?: string;
  /** Pedidos de OK que se aprueban o rechazan desde este mensaje. */
  oks?: string[];
}
export interface PasoOrq {
  k: 'pen' | 'tool' | 'sub' | 'txt' | 'err';
  s: string;
}
export interface PedidoOk {
  id: string;
  que: string;
  como: string;
  /** Si están, aprobarlo ejecuta justo esto, sin abrir un turno del Orquestador. */
  acciones?: AccionGuardada[];
  estado: 'abierta' | 'aprobada' | 'rechazada' | 'descartada' | 'vencida';
  t: number;
}
export interface Login {
  id: string;
  perfil: string;
  urls: string[];
  cuenta: string;
  nav: 'chrome' | 'msedge';
  sesion?: string;
  tareas: string[];
  estado: 'abierta' | 'hecha';
  creada: number;
  cerrada?: number;
  avisado?: boolean;
  como?: string;
  avisados?: string[];
}
interface Cuenta {
  cuenta: string;
  slug: string;
  estado: 'pendiente' | 'ok';
  desde: number;
}
interface Decision {
  t: number;
  txt: string;
}
/** Ephemeral task: un pedido corto de solo lectura. Cuando la persona la finaliza, se borra. */
export interface Efimera {
  id: string;
  /** Vacío si no es de un proyecto. */
  proyectoId: string;
  pedido: string;
  modelo?: Modelo;
  /** nueva: preparando el arranque. interrumpida: falló, se cortó o la detuvieron; el motivo está en error. */
  estado: 'nueva' | 'curso' | 'revisar' | 'interrumpida';
  creada: number;
  act: number;
  durMs?: number;
  resultado?: string;
  error?: string;
}
/** Como se guardaban antes de ser tarjetas: solo las terminadas, con el resultado o "No terminó: motivo". */
interface EfimeraVieja {
  id?: string;
  proyectoId?: string;
  pedido: string;
  resultado?: string;
  t?: number;
}
export interface Novedad {
  t: number;
  id: string;
  k: 'on' | 'ok' | 'wt' | 'al';
  s: string;
}
export interface Estado {
  version: number;
  config: Config;
  proyectos: Proyecto[];
  tareas: Tarea[];
  esc: Escalacion[];
  uso: Uso | null;
  /** Sesión, contexto usado y cantidad de rotaciones del Orquestador. */
  orq?: string | null;
  /** Dónde está la sesión del Orquestador. */
  orqEnt?: string;
  orqCtx?: number;
  orqRot?: number;
  orqSug?: string | null;
  orqHist?: Mensaje[];
  okOrq?: PedidoOk[];
  logins?: Login[];
  cuentas?: Cuenta[];
  decisiones?: Record<string, Decision[]>;
  plantillas?: Plantilla[];
  efimeras?: Efimera[];
  /** Solo en estados guardados por versiones anteriores: al abrir pasan a efimeras. */
  efiRec?: EfimeraVieja[];
  artLeidos?: { link: string; path: string; t: number }[];
  feed?: Novedad[];
  /** Carpetas con copias de sesiones de navegador, para borrarlas cuando la tarea termina. */
  pwDirs?: { t: string; p: string }[];
}
/** De dónde sale un rol, en el orden en que gana cuando dos se llaman igual (el de Claude Code). */
export type FuenteRol = 'proyecto' | 'usuario' | 'plugin';
/** Un agente de Claude Code que se puede usar como rol. */
export interface Rol {
  ent: IdEntorno;
  /** El nombre con el que lo busca claude --agent: el name, o plugin:carpeta:name en los de un plugin. */
  n: string;
  d: string;
  fuente: FuenteRol;
  /** El proyecto en que vale: los del proyecto y los plugins que activa su configuración. */
  proy?: string;
  /** El plugin, como lo nombra Claude Code (nombre@marketplace). */
  plugin?: string;
  archivo: string;
}
/** Sesión de navegador preparada para un agente. */
export interface SesionNav {
  cuenta: string;
  slug: string;
  dir: string;
  /** Navegador que puede usar esa copia. Vacío: Edge. */
  exe?: string;
}

// Actividad de una tarea

export interface Item {
  tool: string;
  input: EntradaTool;
}
/** Lo que se dibuja en la actividad de una tarea. */
export interface Entrada {
  k: Marca;
  s: string;
  t: number | null;
  id?: string;
  tool?: string;
  input?: EntradaTool;
  out?: string;
  err?: boolean;
}
export interface Contexto {
  tools: Record<string, BloqueMsg>;
  by: Record<string, Entrada>;
}
