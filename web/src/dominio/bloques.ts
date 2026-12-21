// Bloques ```tipo {json}``` con los que los agentes piden cosas, y la respuesta JSON del Orquestador.
import type { Bloques } from './acciones.ts';
import { CATS } from './constantes.ts';
import type { AccionGuardada, Categoria } from './tipos.ts';

export function parseOrq(s?: string | null): { respuesta: string; siguiente?: string | null; acciones: AccionGuardada[] } {
  const m = /\{[\s\S]*\}/.exec(s || '');
  if (m) {
    try {
      const j = JSON.parse(m[0]);
      return {
        respuesta: String(j.respuesta || ''),
        siguiente: limpiaSug(j.siguiente),
        acciones: Array.isArray(j.acciones) ? j.acciones.filter((a: AccionGuardada | null) => a && typeof a.tipo === 'string').slice(0, 20) : []
      };
    } catch {}
  }
  return { respuesta: String(s || '').trim(), acciones: [] };
}
export function bloques<T extends keyof Bloques>(s: string | null | undefined, tipo: T): Bloques[T][] {
  const r: Bloques[T][] = [],
    re = new RegExp('```' + tipo + '\\s*([\\s\\S]*?)```', 'gi');
  let m: RegExpExecArray | null;
  while ((m = re.exec(s || ''))) {
    try {
      r.push(JSON.parse(m[1]!));
    } catch {}
  }
  return r;
}
export const sinBloques = (s: unknown) =>
  String(s || '')
    .replace(/```(equipo|responder|subir|escalar|login|artifact|abrir|siguiente|vuelta)[\s\S]*?```/gi, '')
    .trim();
export const limpiaSug = (c: unknown) => {
  const v = String(c ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return v && v !== 'null' ? v : null;
};
export const sugDe = (s: string) => limpiaSug(bloques(s, 'siguiente')[0]?.texto);
export function legible(s: string) {
  const L = (v: unknown) => ([] as unknown[]).concat(v || []).map(String);
  return String(s || '')
    .replace(/```siguiente[\s\S]*?```/gi, '')
    .replace(/```(escalar|login|artifact|equipo|responder|subir|abrir|vuelta|veredicto)\s*([\s\S]*?)```/gi, (m, k: string, c: string) => {
      let j;
      try {
        j = JSON.parse(c);
      } catch {
        return m;
      }
      if (!j || typeof j !== 'object') return m;
      k = k.toLowerCase();
      if (k === 'escalar')
        return (
          '**Consulta' +
          (CATS[j.categoria as Categoria] ? ' · ' + CATS[j.categoria as Categoria] : '') +
          ':** ' +
          String(j.pregunta || '') +
          (j.contexto ? '\n\n' + String(j.contexto) : '') +
          (L(j.opciones).length
            ? '\n\n' +
              L(j.opciones)
                .map((o, i) => i + 1 + '. ' + o)
                .join('\n')
            : '')
        );
      if (k === 'vuelta')
        return (
          `**Vuelta: ${j.cumplido === true ? 'cumplió la condición' : j.avance === true ? 'con avance' : 'sin avance'}.** ${String(j.evidencia || '')}` +
          (j.notas ? '\n\n**Para la próxima:** ' + String(j.notas) : '')
        );
      if (k === 'veredicto')
        return (
          `**Veredicto: ${j.aprueba === true ? 'aprueba' : j.aprueba === false ? 'pide cambios' : 'no se pronunció'}.**` +
          L(j.hallazgos)
            .map(h => '\n- ' + h)
            .join('')
        );
      if (k === 'abrir') return '**Te abrió:** ' + L(j.rutas || j.ruta).join(', ');
      if (k === 'login')
        return '**Pide iniciar sesión**' + (j.cuenta ? ' con ' + j.cuenta : '') + (L(j.urls).length ? ': ' + L(j.urls).join(', ') : '');
      if (k === 'artifact') return '**Pide leer artifacts:** ' + L(j.links || j.link).join(', ');
      if (k === 'responder') return '**Respondió la consulta** ' + String(j.consulta || '').slice(0, 8) + ': ' + String(j.respuesta || '');
      if (k === 'subir') return '**Subió la consulta** ' + String(j.consulta || '').slice(0, 8) + (j.critica === true ? ' (crítica)' : '');
      const P = [];
      if (Array.isArray(j.sumar) && j.sumar.length)
        P.push('sumó a ' + j.sumar.map((h: { nombre?: string; titulo?: string } | null) => h?.nombre || h?.titulo || '?').join(', '));
      if (Array.isArray(j.mensajes) && j.mensajes.length) P.push('mandó ' + j.mensajes.length + ' mensaje(s)');
      if (L(j.cerrar).length) P.push('cerró a ' + L(j.cerrar).join(', '));
      return '**Equipo:** ' + (P.join('; ') || 'sin cambios');
    });
}
export function sacarEsc(s?: string | null): { pregunta: string; contexto: string; opciones: string[]; categoria?: Categoria | '' } | null {
  const m = /```escalar\s*([\s\S]*?)```/i.exec(s || '');
  if (!m) return null;
  try {
    const j = JSON.parse(m[1]!);
    return {
      pregunta: String(j.pregunta || '').trim() || m[1]!.trim(),
      contexto: String(j.contexto || ''),
      opciones: Array.isArray(j.opciones) ? j.opciones.map(String).slice(0, 6) : [],
      categoria: Object.hasOwn(
        CATS,
        String(j.categoria || '')
          .toLowerCase()
          .trim()
      )
        ? (String(j.categoria).toLowerCase().trim() as Categoria)
        : ''
    };
  } catch {
    return { pregunta: m[1]!.trim(), contexto: '', opciones: [] };
  }
}
