// Workflow: un plan de pasos que la persona aprueba y HiveAgents ejecuta en orden. Acá están las reglas, sin procesos ni pantalla: qué plan
// vale, qué espera cada paso y cuáles pueden arrancar.
import { lista } from '../base/texto.ts';
import { MOD } from './constantes.ts';
import type { Flujo, Modelo, PasoFlujo, PasoPlan, Tarea } from './tipos.ts';

export const MAX_PASOS = 12;
/** A la vez por workflow, y solo los que leen. */
export const MAX_PARALELO = 3;
/** Los rechazos que junta un paso, sumando todas sus verificaciones, antes de que el workflow se detenga. */
export const MAX_RECHAZOS = 2;
/** Cuánto de lo que informó un paso se guarda para los que siguen. */
const RESULTADO = 6000;

/** El workflow de la tarea, si todavía no terminó. */
export const flujoVivo = (t?: Tarea | null): Flujo | undefined => (t?.flujo && t.flujo.estado !== 'terminado' && t.estado !== 'hecha' ? t.flujo : undefined);

// En una línea: con saltos podría pasar por otro renglón del plan que se aprueba.
const renglon = (v: unknown) => String(v ?? '').replace(/\s+/g, ' ').trim();
/** Los pasos que pide una acción, o por qué el plan no sirve. */
export function leerPasos(v: unknown): PasoPlan[] | string {
  if (!Array.isArray(v) || !v.length) return 'Faltan los pasos.';
  if (v.length > MAX_PASOS) return `Tiene ${v.length} pasos: el máximo es ${MAX_PASOS}.`;
  const P: PasoPlan[] = [];
  for (const [i, x] of v.entries()) {
    const a = (x && typeof x === 'object' ? x : {}) as { [K in keyof PasoPlan]?: unknown },
      id = renglon(a.id),
      titulo = renglon(a.titulo).slice(0, 140),
      detalle = String(a.detalle ?? '').trim(),
      verifica = renglon(a.verifica);
    if (!/^[\p{L}\d_-]{1,40}$/u.test(id)) return `El paso ${i + 1} no tiene un id válido: letras, números, - o _, hasta 40.`;
    if (P.some(p => p.id === id)) return `Hay dos pasos con el id "${id}".`;
    if (!titulo) return `Al paso "${id}" le falta el título.`;
    if (!detalle) return `Al paso "${id}" le falta el detalle de qué hacer.`;
    if (a.escribe != null && typeof a.escribe !== 'boolean') return `En el paso "${id}", "escribe" tiene que ser true o false.`;
    P.push({
      id,
      titulo,
      detalle,
      rol: renglon(a.rol).slice(0, 120) || 'general',
      ...(MOD.includes(a.modelo as Modelo) && { modelo: a.modelo as Modelo }),
      // Si no lo dice, se toma lo que no puede pisar a otro.
      escribe: a.escribe == null ? !verifica : a.escribe === true,
      depende: [...new Set(lista(a.depende).map(renglon).filter(Boolean))],
      ...(verifica && { verifica })
    });
  }
  const hay = (id: string) => P.find(p => p.id === id);
  for (const p of P) {
    const falta = p.depende.find(d => !hay(d));
    if (falta) return `El paso "${p.id}" depende de "${falta}", que no existe.`;
    if (!p.verifica) continue;
    if (p.verifica === p.id) return `El paso "${p.id}" no se puede verificar a sí mismo.`;
    const x = hay(p.verifica);
    if (!x) return `El paso "${p.id}" verifica "${p.verifica}", que no existe.`;
    if (x.verifica) return `El paso "${p.id}" verifica "${x.id}", que ya es una verificación.`;
  }
  // Verificar algo es esperar a que esté.
  for (const p of P) if (p.verifica && !anteriores(P, p.id).has(p.verifica)) p.depende.push(p.verifica);
  const c = ciclo(P, id => hay(id)!.depende);
  if (c) return `Los pasos se esperan entre sí: ${c.join(' → ')}.`;
  // Lo que sigue a un paso verificado espera que lo aprueben: no puede ser algo que esa verificación necesita.
  const E = esperas(P),
    c2 = ciclo(P, id => E.get(id)!);
  if (!c2) return P;
  const porque = c2.slice(1).flatMap((x, i) => (hay(c2[i]!)!.depende.includes(x) ? [] : `"${c2[i]}" espera a que "${x}" apruebe "${hay(x)!.verifica}"`));
  return `Los pasos se esperan entre sí: ${c2.join(' → ')}. ${porque.join('; ')}, porque trabaja sobre lo que se verifica. Que la verificación no dependa de lo que viene después del paso que verifica.`;
}
/** El primer ciclo, con el paso repetido al final. */
function ciclo(P: PasoPlan[], antes: (id: string) => Iterable<string>): string[] | undefined {
  const listo = new Set<string>();
  const ver = (id: string, via: string[]): string[] | undefined => {
    if (via.includes(id)) return [...via.slice(via.indexOf(id)), id];
    if (listo.has(id)) return;
    for (const d of antes(id)) {
      const c = ver(d, [...via, id]);
      if (c) return c;
    }
    listo.add(id);
    return;
  };
  for (const p of P) {
    const c = ver(p.id, []);
    if (c) return c;
  }
  return;
}
/** Todo lo que tiene que estar antes que ese paso, directo o no. */
function anteriores(P: PasoPlan[], id: string) {
  const R = new Set<string>(),
    ver = (x: string) => {
      for (const d of P.find(p => p.id === x)?.depende || [])
        if (!R.has(d)) {
          R.add(d);
          ver(d);
        }
    };
  ver(id);
  return R;
}
/**
 * Qué espera cada paso: sus dependencias y que las aprueben quienes las verifican, para no trabajar sobre algo que todavía se puede corregir.
 * Las verificaciones de un mismo paso no se esperan entre ellas. Un plan válido no tiene ciclos acá: leerPasos lo controla.
 */
export function esperas(P: PasoPlan[]): Map<string, Set<string>> {
  const E = new Map(P.map(p => [p.id, new Set(p.depende)]));
  for (const p of P)
    for (const a of anteriores(P, p.id)) for (const v of P) if (v.verifica === a && v.id !== p.id && v.verifica !== p.verifica) E.get(p.id)!.add(v.id);
  return E;
}
/** Los que esperan a ese paso, directo o no, en el orden del plan: dependen de él o de lo que él verifica. */
export function siguientes<T extends PasoPlan>(P: T[], id: string): T[] {
  const E = esperas(P),
    R = new Set([id]);
  for (let mas = true; mas; ) {
    mas = false;
    for (const p of P)
      if (!R.has(p.id) && [...E.get(p.id)!].some(x => R.has(x))) {
        R.add(p.id);
        mas = true;
      }
  }
  return P.filter(p => p.id !== id && R.has(p.id));
}
/**
 * Los pasos que pueden arrancar ahora, en el orden del plan. Los que leen van hasta de a 3; uno que escribe va solo, porque la carpeta es la
 * misma. Con uno fallado no arranca ninguno nuevo: solo siguen los que ya habían arrancado alguna vez.
 */
export function arrancables(f: Flujo): PasoFlujo[] {
  if (f.estado !== 'activo') return [];
  const E = esperas(f.pasos),
    en = f.pasos.filter(p => p.estado === 'curso'),
    fallo = f.pasos.some(p => p.estado === 'fallo'),
    R: PasoFlujo[] = [];
  for (const p of f.pasos) {
    // Uno que corrige espera a que cierren todos los que lo estaban verificando.
    if (p.estado !== 'pendiente' || (fallo && !p.tareaId) || en.some(v => v.verifica === p.id) || [...E.get(p.id)!].some(d => f.pasos.find(x => x.id === d)!.estado !== 'listo')) continue;
    const van = [...en, ...R];
    if (p.escribe ? van.length : van.length >= MAX_PARALELO || van.some(x => x.escribe)) continue;
    R.push(p);
  }
  return R;
}
export const listos = (f: Flujo) => f.pasos.filter(p => p.estado === 'listo').length;
export const nuevoFlujo = (P: PasoPlan[]): Flujo => ({ estado: 'activo', pasos: P.map(p => ({ ...p, depende: [...p.depende], estado: 'pendiente', rechazos: 0 })) });
/** Los pasos sin nada de lo que pasó al correrlos: lo que guarda una plantilla. */
export const planDe = (f: Flujo): PasoPlan[] =>
  f.pasos.map(({ id, titulo, detalle, rol, modelo, escribe, depende, verifica }) => ({ id, titulo, detalle, rol, ...(modelo && { modelo }), escribe, depende: [...depende], ...(verifica && { verifica }) }));
export const recortar = (s: string, n = RESULTADO) => (s.length > n ? s.slice(0, n).trimEnd() + '\n(recortado)' : s);

/** El veredicto con el que cierra una verificación, o undefined si no lo dio. */
export function leerVeredicto(L: { aprueba?: unknown; hallazgos?: unknown }[]) {
  const v = L.at(-1);
  if (typeof v?.aprueba !== 'boolean') return;
  return { aprueba: v.aprueba, hallazgos: lista(v.hallazgos).map(String).filter(Boolean).slice(0, 20) };
}

/** Texto libre dentro de lo que se aprueba. Cada renglón va con una barra adelante: así no puede pasar por otro paso ni por otro dato. */
export const conBarra = (s: string) => s.split(/\r\n|[\n\r\u2028\u2029\u0085\v\f]/).map(l => '   | ' + l).join('\n');
/** Todos los pasos como los ve la persona antes de aprobar. */
export const planTxt = (P: PasoPlan[]) =>
  P.map((p, i) =>
    [
      `${i + 1}. ${p.titulo} [${p.id}]`,
      `   ${[p.escribe ? 'Edita archivos' : 'Solo lee', p.rol, p.modelo, p.depende.length ? 'después de ' + p.depende.join(', ') : 'arranca primero', p.verifica && 'verifica ' + p.verifica].filter(Boolean).join(' · ')}`,
      conBarra(p.detalle)
    ].join('\n')
  ).join('\n\n');
