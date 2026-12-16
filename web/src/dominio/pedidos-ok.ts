// Pedidos de OK del Orquestador (acción pedir_ok) y la respuesta que la persona escribe en el chat.
// Ante la duda no es respuesta: el mensaje sigue su camino normal y el pedido queda pendiente.
import { OK_VENCE } from './constantes.ts';
import { S } from './estado.ts';
import type { Mensaje, PedidoOk } from './tipos.ts';

export const vigente = (o: PedidoOk, ahora = Date.now()) => o.estado === 'abierta' && ahora - (o.t || 0) <= OK_VENCE;

const SI =
  /^(ok|oka|okay|okey|oki|dale|si|sisi|sip|yes|aprob(ado|ada|ados|adas|alo|ala|alos|alas)|apruebo|autoriz(ado|ada|o|alo|ala)|confirm(ado|o)|adelante|avanza|segui|procede|metele|hace(lo|la|los|las)|ejecuta(lo|la|los|las)|corre(lo|la|los|las)|de una|por supuesto|esta bien|me parece bien|(te doy|tenes) (el|mi) ok)$/;
const NO =
  /^(no|nop|nah|mejor no|no (lo|la|los|las) (hagas|ejecutes|corras|apruebo|autorizo)|no (hagas|ejecutes) nada|no (apruebo|autorizo)|cancel(a|alo|ala|alos|alas|ado)|rechaz(o|ado|ada|alo|ala)|denegado|olvidalo)$/;
/** Acompañan a un sí o a un no, pero solos no dicen nada. */
const RELLENO = /^(por favor|porfa|gracias|nomas|perfecto|genial|barbaro|buenisimo|claro|che)$/;
/** "Ok, leelos": cada fila es [lo que escribe la persona, los verbos con que lo dice el pedido]. */
const VERBOS: [RegExp, RegExp][] = [
  [/^(lee|mira|revisa|consulta|busca|trae|lista)(lo|la|los|las)?$/, /\b(leer|leo|ver|mirar|revisar|consultar|buscar|traer|listar)\b/],
  [/^(pushea|subi)(lo|la|los|las)?$/, /\b(push|pushear|pusheo|subir|subo)\b/],
  [/^mergea(lo|la|los|las)?$/, /\b(merge|mergear|mergeo)\b/],
  [/^publica(lo|la|los|las)?$/, /\b(publicar|publico)\b/],
  [/^(deploya|desplega)(lo|la|los|las)?$/, /\b(deploy|deployar|desplegar|despliego)\b/],
  [/^(crea|abri)(lo|la|los|las)?$/, /\b(crear|creo|abrir|abro)\b/],
  [/^comenta(lo|la|los|las)?$/, /\b(comentar|comento)\b/],
  [/^(manda|envia)(lo|la|los|las)?$/, /\b(mandar|mando|enviar|envio)\b/],
  [/^cerra(lo|la|los|las)?$/, /\b(cerrar|cierro)\b/],
  [/^(borra|elimina)(lo|la|los|las)?$/, /\b(borrar|borro|eliminar|elimino)\b/]
];
/** El verbo que escribió la persona es todo lo que pide el pedido: "leelos" no aprueba "leer los issues y comentar". */
function cubre(verbo: string, q: string) {
  const L = VERBOS.filter(v => v[1].test(q));
  return L.length === 1 && L[0]![0].test(verbo) && (q.match(/\b[a-z]{2,}[aei]r\b/g) || []).every(i => L[0]![1].test(i));
}
const llano = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');

/** Una respuesta es corta; con más palabras, frases() tardaría o desbordaría la pila. */
const PALABRAS = 12;
/** Parte las palabras en frases conocidas, de a 4 como mucho. Devuelve null si sobra algo. */
function frases(P: string[], es: (f: string) => boolean): string[] | null {
  if (!P.length) return [];
  for (let n = Math.min(4, P.length); n; n--) {
    const f = P.slice(0, n).join(' ');
    const r = es(f) && frases(P.slice(n), es);
    if (r) return [f, ...r];
  }
  return null;
}
/** Qué contestó la persona a ese pedido. Todo el mensaje tiene que ser un sí o un no: una pregunta, una condición o un pedido aparte dan null. */
export function respuestaOk(texto: string, que: string): 'si' | 'no' | null {
  const s = llano(texto)
    .replace(/[\u{1F44D}\u{1F44C}][\u{1F3FB}-\u{1F3FF}]?/gu, ' ok ')
    .replace(/[\s.,;:!¡]+/g, ' ')
    .trim();
  // Queda afuera cualquier otro signo: ?, números, comillas, rutas.
  if (!/^[a-z ]+$/.test(s)) return null;
  // "siii", "daleee", "okk"
  const P = s.split(' ').map(p => p.replace(/^(ok|si|no|dale)(.)\2*$/, (t, b: string, c: string) => (b.endsWith(c) ? b : t)));
  if (P.length > PALABRAS) return null;
  const q = llano(que),
    hace = (f: string) => cubre(f, q);
  const si = frases(P, f => SI.test(f) || RELLENO.test(f) || hace(f));
  if (si?.some(f => SI.test(f) || hace(f))) return 'si';
  const no = frases(P, f => NO.test(f) || RELLENO.test(f));
  return no?.some(f => NO.test(f)) ? 'no' : null;
}

/**
 * A qué pedidos contesta un mensaje de la persona. Está claro si el último mensaje que ella tenía a la vista, o el
 * que citó, es el de ese pedido y no hay otro pendiente. Si no está claro, tiene que elegir; si lo último que vio era
 * otra respuesta o una pregunta de un agente, el mensaje habla de eso y no de un pedido.
 */
export function contesta(m: Mensaje): { v: 'si' | 'no'; pedidos: PedidoOk[]; claro: boolean } | null {
  if (m.rol !== 'vos' || m.auto || m.citaEsc) return null;
  // Lo pedido o cambiado después de que escribió no cuenta: no lo había visto.
  const P = (S.okOrq || []).filter(o => vigente(o) && o.t <= m.t);
  const H = S.orqHist || [],
    antes = H.slice(0, H.indexOf(m));
  const de = m.cita ? antes.find(x => x.id === m.citaId) : antes.findLast(x => x.rol === 'orq');
  const suyos = P.filter(o => de?.oks?.includes(o.id));
  if (!suyos.length && (m.cita || !de?.auto || de.esc || de.login)) return null;
  const pedidos = m.cita ? suyos : P;
  for (const o of pedidos) {
    const v = respuestaOk(m.texto, o.que);
    if (v) return { v, pedidos, claro: pedidos.length === 1 && suyos.length === 1 };
  }
  return null;
}
