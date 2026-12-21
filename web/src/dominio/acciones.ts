// Acciones que el Orquestador puede pedir (las que describe su prompt) y bloques que pueden mandar los agentes.
import type { AccionGuardada, Modelo, PasoPlan, Prioridad } from './tipos.ts';

type Accion =
  | {
      tipo: 'crear_tarea';
      proyecto: string;
      titulo: string;
      detalle: string;
      rol: string;
      ticket?: string;
      modelo?: Modelo | '';
      worktree?: boolean;
      iniciar?: boolean;
      prioridad?: Prioridad;
      nombre?: string;
      loop?: PedidoLoop;
    }
  | { tipo: 'loop'; tarea: string; hacer: 'pausar' | 'reanudar' | 'cortar' | 'ahora' | 'limites'; max_vueltas?: number; cada_min?: number }
  | {
      tipo: 'crear_workflow';
      proyecto: string;
      titulo: string;
      objetivo: string;
      ticket?: string;
      worktree?: boolean;
      prioridad?: Prioridad;
      pasos: (Omit<PasoPlan, 'rol' | 'modelo'> & { rol?: string; modelo?: Modelo | '' })[];
    }
  | { tipo: 'workflow'; tarea: string; hacer: 'pausar' | 'reanudar' | 'cortar' | 'reintentar' | 'desde'; paso?: string }
  | { tipo: 'guardar_plantilla'; tarea: string; nombre: string }
  | { tipo: 'usar_plantilla'; plantilla: string; proyecto: string; titulo: string; pedido?: string; ticket?: string; worktree?: boolean; prioridad?: Prioridad }
  | { tipo: 'borrar_plantilla'; plantilla: string }
  | { tipo: 'ephemeral'; proyecto?: string; pedido: string; modelo?: Modelo | '' }
  | { tipo: 'leer_ephemeral'; tarea: string }
  | { tipo: 'finalizar_ephemeral'; tarea: string }
  | { tipo: 'iniciar'; tarea: string }
  | { tipo: 'detener'; tarea: string }
  | { tipo: 'mensaje'; tarea: string; texto: string }
  | { tipo: 'responder'; consulta: string; texto: string }
  | { tipo: 'permiso'; consulta: string; aprobar: boolean; motivo?: string }
  | { tipo: 'a_la_persona'; consulta?: string; tarea?: string }
  | { tipo: 'hecha'; tarea: string; forzar?: boolean }
  | { tipo: 'prioridad'; tarea: string; nivel: Prioridad }
  | { tipo: 'decision'; proyecto: string; texto: string }
  | { tipo: 'olvidar_decision'; proyecto: string; n: number }
  | { tipo: 'abrir_login'; cuenta?: string; urls: string[]; perfil?: string; propio?: boolean; navegador?: 'chrome' | 'msedge'; tareas?: string[] }
  | { tipo: 'login_listo'; login: string }
  | { tipo: 'leer_artifact'; link: string; tarea?: string }
  | { tipo: 'abrir'; rutas: string[]; ruta?: string }
  | { tipo: 'pedir_ok'; que: string; como: string }
  | { tipo: 'leer_externo'; comando: string; proyecto?: string }
  | { tipo: 'agregar_proyecto'; carpeta: string; nombre: string; entorno?: string }
  | { tipo: 'quitar_proyecto'; proyecto: string };
interface PedidoLoop {
  hasta: string;
  ritmo: 'seguido' | 'intervalo';
  cada_min?: number;
  max_vueltas: number;
}
export type TipoAccion = Accion['tipo'];

/** Lo que llega del modelo: se conoce el tipo de acción, pero cada campo hay que convertirlo o validarlo al usarlo. */
export type Recibida<A = Accion> = A extends { tipo: infer T } ? { tipo: T } & { [K in Exclude<keyof A, 'tipo'>]?: unknown } : never;
export type De<T extends TipoAccion> = Recibida<Extract<Accion, { tipo: T }>>;

/** Se usa en el default de un switch: si falta manejar una acción, no compila. Devuelve su tipo para mostrarlo. */
export const sinManejar = (a: never) => (a as AccionGuardada).tipo;

/** Bloques ```tipo {json}``` de los agentes, del panel y del comité. Los campos vienen del modelo, sin validar. */
export interface Bloques {
  equipo: { sumar?: unknown; mensajes?: unknown; cerrar?: unknown };
  responder: { consulta?: unknown; respuesta?: unknown };
  subir: { consulta?: unknown; critica?: unknown };
  login: PedidoLogin;
  artifact: { links?: unknown; link?: unknown };
  abrir: { rutas?: unknown; ruta?: unknown };
  siguiente: { texto?: unknown };
  voto: { opcion?: unknown; respuesta?: unknown; motivo?: unknown; aprueba?: unknown };
  vuelta: { cumplido?: unknown; avance?: unknown; evidencia?: unknown; notas?: unknown };
  veredicto: { aprueba?: unknown; severidad?: unknown; hallazgos?: unknown };
}
export interface PedidoLogin {
  cuenta?: unknown;
  perfil?: unknown;
  urls?: unknown;
  propio?: unknown;
  navegador?: unknown;
}
/** Integrante que un agente quiere sumar a su equipo. */
export interface PedidoEquipo {
  nombre?: unknown;
  rol?: unknown;
  titulo?: unknown;
  detalle?: unknown;
  modelo?: unknown;
}
