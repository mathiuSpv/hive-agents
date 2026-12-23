// Markdown mínimo a HTML. Escapa todo antes de convertir: lo que devuelve se puede usar como innerHTML.

import { esc } from './texto.ts';

type Lista = { t: 'ol' | 'ul'; it: string[][]; start: number };

export function md(src?: string | null) {
  const out: string[] = [],
    L = esc(src || '').split('\n');
  let i = 0,
    list: Lista | null = null,
    para: string[] = [];
  const inl = (t: string) =>
    t
      .replace(/`([^`\n]+)`/g, '<code>$1</code>')
      .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
      .replace(/__([^_\n]+?)__/g, '<b>$1</b>')
      .replace(/(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s).,;:!?]|$)/g, '$1<i>$2</i>')
      .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1 <span class="url">$2</span>');
  const item = (l: string) => /^( {0,1})([-*•]|\d+[.)])\s+(.*)$/.exec(l);
  const tipo = (m: RegExpExecArray) => (/\d/.test(m[2]) ? 'ol' : 'ul');
  const cerrarPara = () => {
    if (para.length) {
      out.push('<p>' + para.map(inl).join('<br>') + '</p>');
      para = [];
    }
  };
  const cerrarLista = () => {
    if (list) {
      out.push(
        '<' +
          list.t +
          (list.t === 'ol' && list.start !== 1 ? ' start="' + list.start + '"' : '') +
          '>' +
          list.it.map(x => '<li>' + x.map(inl).join('<br>') + '</li>').join('') +
          '</' +
          list.t +
          '>'
      );
      list = null;
    }
  };
  const flush = () => {
    cerrarPara();
    cerrarLista();
  };
  const fila = (r: string) => /^\s*\|.*\|\s*$/.test(r),
    sepr = (r: string) => /^\s*\|[\s:|-]+\|\s*$/.test(r),
    celdas = (r: string) =>
      r
        .trim()
        .slice(1, -1)
        .split('|')
        .map(c => c.trim());
  while (i < L.length) {
    const l = L[i];
    let m: RegExpExecArray | null;
    if (/^\s*```/.test(l)) {
      flush();
      const b: string[] = [];
      i++;
      while (i < L.length && !/^\s*```/.test(L[i])) b.push(L[i++]);
      i++;
      out.push('<pre><code>' + b.join('\n') + '</code></pre>');
      continue;
    }
    if (fila(l)) {
      flush();
      const rows: string[] = [];
      while (i < L.length && fila(L[i])) rows.push(L[i++]);
      const head = rows.length > 1 && sepr(rows[1]);
      out.push(
        '<table>' +
          rows
            .filter(r => !sepr(r))
            .map(
              (r, j) =>
                '<tr>' +
                celdas(r)
                  .map(c => (head && j === 0 ? '<th>' + inl(c) + '</th>' : '<td>' + inl(c) + '</td>'))
                  .join('') +
                '</tr>'
            )
            .join('') +
          '</table>'
      );
      continue;
    }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(l)) {
      flush();
      out.push('<hr>');
      i++;
      continue;
    }
    if ((m = /^\s*#{1,6}\s+(.*)$/.exec(l))) {
      flush();
      out.push('<h4>' + inl(m[1]) + '</h4>');
      i++;
      continue;
    }
    if (list && /^\s{2,}\S/.test(l)) {
      const sub = /^\s*([-*•]|\d+[.)])\s+(.*)$/.exec(l);
      list.it[list.it.length - 1].push(sub ? (/\d/.test(sub[1]) ? sub[1] + ' ' : '• ') + sub[2] : l.trim());
      i++;
      continue;
    }
    if ((m = item(l))) {
      cerrarPara();
      const t = tipo(m);
      if (list && list.t !== t) cerrarLista();
      if (!list) list = { t, it: [], start: t === 'ol' ? parseInt(m[2], 10) || 1 : 1 };
      list.it.push([m[3]]);
      i++;
      continue;
    }
    if (!l.trim()) {
      if (list) {
        let j = i + 1;
        while (j < L.length && !L[j].trim()) j++;
        const nx = j < L.length ? item(L[j]) : null;
        if (nx && tipo(nx) === list.t) {
          i = j;
          continue;
        }
        if (j < L.length && /^\s{2,}\S/.test(L[j])) {
          i = j;
          continue;
        }
      }
      flush();
      i++;
      continue;
    }
    if (list) cerrarLista();
    para.push(l);
    i++;
  }
  flush();
  return out.join('');
}
