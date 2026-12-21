// El encabezado YAML de los .md con formato de subagente de Claude Code (los revisores del comité y los roles): lo que va entre dos
// líneas --- al principio, y debajo, el cuerpo.

const sangria = (l: string | undefined) => l != null && (!l.trim() || /^\s/.test(l));

/** El encabezado YAML de un subagente: clave: valor, con comillas, comentarios, valores de varias líneas y bloques | o >. */
function campos(fm: string, usados: ReadonlySet<string>, mayusculas: boolean): Record<string, string> | string {
  const C: Record<string, string> = {},
    L = fm.split('\n');
  for (let i = 0; i < L.length; i++) {
    const l = L[i]!;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const m = /^([A-Za-z][\w-]*)[ \t]*:(?:[ \t]+(.*))?$/.exec(l);
    if (!m) return `la línea ${i + 2} del encabezado no tiene la forma clave: valor`;
    const k = mayusculas ? m[1]! : m[1]!.toLowerCase();
    if (k in C) return `${k} está dos veces en el encabezado`;
    // Lo que sigue con sangría es de esta clave.
    const sigue: string[] = [];
    while (i + 1 < L.length && sangria(L[i + 1])) sigue.push(L[++i]!);
    while (sigue.length && !sigue.at(-1)!.trim()) sigue.pop();
    if (!usados.has(k)) continue;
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

export type Encabezado = { campos: Record<string, string>; cuerpo: string; crudo: string } | { error: string; sinEncabezado?: true };
/**
 * Lee el encabezado y el cuerpo. usados son los campos que importan, en minúsculas: los demás (tools, color, listas, mapas) se saltean
 * como hace Claude Code con los que no conoce. mayusculas: Name no es name, como en YAML y en Claude Code (los revisores aceptan las dos).
 * sinEncabezado: el archivo no empieza con ---, como una nota al lado de los agentes. crudo: el encabezado tal como está.
 */
export function leerEncabezado(texto: string, usados: ReadonlySet<string>, { mayusculas = false } = {}): Encabezado {
  const s = String(texto || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
  if (!s.trim()) return { error: 'el archivo está vacío', sinEncabezado: true };
  const m = /^---[ \t]*\n((?:.*\n)*?)---[ \t]*(?:\n([\s\S]*))?$/.exec(s);
  if (!m) return { error: 'tiene que empezar con un encabezado entre dos líneas ---', ...(!/^---[ \t]*\n/.test(s) && { sinEncabezado: true as const }) };
  const C = campos(m[1]!, usados, mayusculas);
  return typeof C === 'string' ? { error: C } : { campos: C, cuerpo: m[2] || '', crudo: m[1]! };
}
