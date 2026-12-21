// Los revisores del comité de aprobación. Cada uno es un .md con el formato de los subagentes de Claude Code: los de fábrica
// vienen en el build (revisores/*.md) y la persona los cambia, suma o saca con archivos en su carpeta y en la de cada proyecto.
import calidad from './revisores/calidad.md';
import datos from './revisores/datos.md';
import funcional from './revisores/funcional.md';
import rendimiento from './revisores/rendimiento.md';
import seguridad from './revisores/seguridad.md';
import tests from './revisores/tests.md';
import { MOD } from './constantes.ts';
import { entProy } from './entornos.ts';
import type { IdEntorno, Modelo, Proyecto } from './tipos.ts';

/** Dónde busca HiveAgents los revisores de la persona: dentro de su carpeta personal (la de cada entorno) y dentro de cada proyecto. */
export const CARPETA_REV = '.claude/hiveagents/revisores';
/** Más largo que esto no se usa: es un prompt, no un documento. */
const LARGO_MAX = 20000;

export type Capa = 'fábrica' | 'usuario' | 'proyecto';
export interface Revisor {
  /** El name del .md: el que reemplaza a otro con el mismo nombre y el que se guarda en Ajustes. */
  nombre: string;
  /** Cómo se muestra (Seguridad, Calidad de código). */
  titulo: string;
  /** El description: de qué se ocupa. */
  foco: string;
  /** Si falta, el modelo del comité que se eligió en Ajustes. */
  modelo?: Modelo;
  /** Si revisa cuando la persona no eligió revisores en Ajustes. */
  defecto: boolean;
  /** Sus instrucciones: van en el prompt después de "sector <titulo>.". */
  cuerpo: string;
  capa: Capa;
  archivo: string;
  /** Cuándo se cambió el archivo, si se sabe: lo que cambió después de crearse una tarea no revisa esa tarea. */
  cambio?: number;
}
/** Como está en el archivo: sin por-defecto hereda el del revisor que reemplaza. */
export type RevisorLeido = Omit<Revisor, 'defecto'> & { defecto?: boolean };
/** Un .md con quitar: true saca de la lista al revisor con ese nombre. */
export interface Quitar {
  nombre: string;
  quitar: true;
  capa: Capa;
  archivo: string;
  cambio?: number;
}
export type Leido = RevisorLeido | Quitar;
export type Lectura = { ok: Leido } | { error: string; nombre?: string };

const SI = /^(true|yes|on|s[ií])$/i,
  NO = /^(false|no|off)$/i;
const NOMBRE = /^[a-z0-9][a-z0-9-]{0,39}$/;
/** Los campos que usa HiveAgents. Los demás (tools, color, listas, mapas) se saltean como hace Claude Code con los que no conoce. */
const USADOS = new Set(['name', 'titulo', 'description', 'model', 'por-defecto', 'quitar']);
const sangria = (l: string | undefined) => l != null && (!l.trim() || /^\s/.test(l));

/** El encabezado YAML de un subagente: clave: valor, con comillas, comentarios, valores de varias líneas y bloques | o >. */
function campos(fm: string): Record<string, string> | string {
  const C: Record<string, string> = {},
    L = fm.split('\n');
  for (let i = 0; i < L.length; i++) {
    const l = L[i]!;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const m = /^([A-Za-z][\w-]*)[ \t]*:(?:[ \t]+(.*))?$/.exec(l);
    if (!m) return `la línea ${i + 2} del encabezado no tiene la forma clave: valor`;
    const k = m[1]!.toLowerCase();
    if (k in C) return `${k} está dos veces en el encabezado`;
    // Lo que sigue con sangría es de esta clave.
    const sigue: string[] = [];
    while (i + 1 < L.length && sangria(L[i + 1])) sigue.push(L[++i]!);
    while (sigue.length && !sigue.at(-1)!.trim()) sigue.pop();
    if (!USADOS.has(k)) continue;
    let v = (m[2] || '').trim();
    const bloque = /^([|>])[+-]?$/.exec(v);
    if (bloque) {
      const B = sigue.map(x => x.trim());
      v = (bloque[1] === '|' ? B.join('\n') : B.map(x => x || '\n').join(' ').replace(/ ?\n ?/g, '\n')).trim();
      C[k] = v;
      continue;
    }
    if (sigue.some(x => /^\s*- /.test(x))) return `${k} no puede ser una lista`;
    v = [v, ...sigue.map(x => x.trim()).filter(Boolean)].join(' ');
    const doble = /^"((?:[^"\\]|\\.)*)"[ \t]*(?:#.*)?$/.exec(v),
      simple = /^'((?:[^']|'')*)'[ \t]*(?:#.*)?$/.exec(v);
    if (doble) {
      try {
        v = String(JSON.parse(`"${doble[1]}"`));
      } catch {
        return `el valor de ${k} tiene un escape que no se entiende`;
      }
    } else if (simple) v = simple[1]!.replace(/''/g, "'");
    else if (/^["']/.test(v)) return `el valor de ${k} abre comillas y no las cierra bien`;
    else v = v.replace(/\s+#.*$/, '');
    C[k] = v;
  }
  return C;
}
function siNo(v: string | undefined, k: string): boolean | undefined | string {
  if (v == null || v === '') return undefined;
  return SI.test(v) ? true : NO.test(v) ? false : `${k} tiene que ser true o false`;
}

/** Lee un revisor. Si está vacío o mal escrito dice por qué, y el nombre si se llegó a leer. */
export function leerRevisor(texto: string, archivo: string, capa: Capa): Lectura {
  const s = String(texto || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  if (!s.trim()) return { error: 'el archivo está vacío' };
  const m = /^---[ \t]*\n((?:.*\n)*?)---[ \t]*(?:\n([\s\S]*))?$/.exec(s);
  if (!m) return { error: 'tiene que empezar con un encabezado entre dos líneas ---' };
  const C = campos(m[1]!);
  if (typeof C === 'string') return { error: C };
  const nombre = (C.name || '').trim().toLowerCase();
  if (!nombre) return { error: 'falta name en el encabezado' };
  if (!NOMBRE.test(nombre)) return { error: `el name "${nombre}" solo puede tener minúsculas, números y guiones (hasta 40)` };
  const quitar = siNo(C.quitar, 'quitar');
  if (typeof quitar === 'string') return { error: quitar, nombre };
  if (quitar) return { ok: { nombre, quitar: true, capa, archivo } };
  const foco = (C.description || '').trim();
  if (!foco) return { error: 'falta description (el foco del revisor)', nombre };
  const cuerpo = (m[2] || '').trim();
  if (!cuerpo) return { error: 'no tiene instrucciones debajo del encabezado', nombre };
  if (cuerpo.length > LARGO_MAX) return { error: `las instrucciones pasan de ${LARGO_MAX} caracteres`, nombre };
  const defecto = siNo(C['por-defecto'], 'por-defecto');
  if (typeof defecto === 'string') return { error: defecto, nombre };
  const mod = (C.model || '').trim().toLowerCase();
  if (mod && mod !== 'inherit' && !MOD.includes(mod as Modelo)) return { error: `model tiene que ser ${MOD.join(', ')} o inherit`, nombre };
  const titulo = (C.titulo || '').trim() || nombre[0]!.toUpperCase() + nombre.slice(1).replace(/-/g, ' ');
  return {
    ok: { nombre, titulo, foco, ...(mod && mod !== 'inherit' && { modelo: mod as Modelo }), ...(defecto != null && { defecto }), cuerpo, capa, archivo }
  };
}

/** Los de fábrica, en el orden en que se muestran. */
export const FABRICA: Revisor[] = Object.entries({ seguridad, calidad, funcional, tests, rendimiento, datos }).map(([n, s]) => {
  const r = leerRevisor(s, `${n}.md`, 'fábrica');
  if ('error' in r || 'quitar' in r.ok || r.ok.defecto == null) throw new Error(`El revisor de fábrica ${n} está mal escrito`);
  return r.ok as Revisor;
});

/** Una capa encima de otra: el mismo nombre reemplaza en su lugar (y sin por-defecto hereda el suyo), quitar lo saca y lo nuevo va al final. */
export function combinar(capas: Leido[][]): Revisor[] {
  const R = [...FABRICA];
  for (const L of capas)
    for (const x of L) {
      const i = R.findIndex(r => r.nombre === x.nombre);
      if ('quitar' in x) {
        if (i >= 0) R.splice(i, 1);
      } else if (i >= 0) R[i] = { ...x, defecto: x.defecto ?? R[i]!.defecto };
      else R.push({ ...x, defecto: x.defecto ?? false });
    }
  return R;
}

/** Lo que se leyó de cada carpeta: la de la persona por entorno y la de cada proyecto. */
const leidos = new Map<string, Leido[]>();
export const claveUsuario = (e: IdEntorno) => 'u:' + e;
export const claveProyecto = (id: string) => 'p:' + id;
export const ponerLeidos = (clave: string, L: Leido[]) => void leidos.set(clave, L);
export const vaciarLeidos = () => leidos.clear();
/** Lo de las carpetas de un proyecto (o, sin proyecto, de la persona en todos sus entornos). */
const capasDe = (p?: Proyecto | null) =>
  p ? [leidos.get(claveUsuario(entProy(p))) || [], leidos.get(claveProyecto(p.id)) || []] : [...leidos].filter(([k]) => k.startsWith('u:')).map(([, L]) => L);
/** Los archivos que cambiaron después de ese momento: no cuentan para una tarea creada antes, que podría haberlos tocado. */
export const cambiadosDesde = (p: Proyecto | null | undefined, desde?: number) => (desde ? capasDe(p).flat().filter(x => x.cambio && x.cambio > desde) : []);

/**
 * Los revisores de un proyecto: los de fábrica, los de la persona en su entorno y los del proyecto. Sin proyecto, los de la persona en
 * todos sus entornos. Con desde, sin los archivos que cambiaron después.
 */
export function revisoresDe(p?: Proyecto | null, desde?: number): Revisor[] {
  const C = capasDe(p);
  return combinar(desde ? C.map(L => L.filter(x => !x.cambio || x.cambio <= desde)) : C);
}
export const revisorDe = (k: string, p?: Proyecto | null, desde?: number) => revisoresDe(p, desde).find(r => r.nombre === k);
/** Lo que la carpeta del proyecto cambia sobre los de fábrica y los de la persona: un repo de otros también puede traer los suyos. */
export function delProyecto(p: Proyecto, desde?: number) {
  const C = capasDe(p).map(L => (desde ? L.filter(x => !x.cambio || x.cambio <= desde) : L)),
    debajo = combinar(C.slice(0, 1)),
    tit = (k: string) => debajo.find(r => r.nombre === k)?.titulo || k,
    hay = (k: string) => debajo.some(r => r.nombre === k);
  const L = C[1] || [];
  return {
    reemplaza: L.filter(x => !('quitar' in x) && hay(x.nombre)).map(x => tit(x.nombre)),
    quita: L.filter(x => 'quitar' in x && hay(x.nombre)).map(x => tit(x.nombre)),
    suma: L.flatMap(x => ('quitar' in x || hay(x.nombre) ? [] : [x.titulo]))
  };
}
/** Cómo se muestra un revisor; si ya no existe, su nombre. */
export const nomRevisor = (k: string, p?: Proyecto | null) => (p && revisorDe(k, p)?.titulo) || revisorDe(k)?.titulo || FABRICA.find(r => r.nombre === k)?.titulo || k;
