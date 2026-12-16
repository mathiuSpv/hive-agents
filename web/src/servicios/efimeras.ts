// Ephemeral tasks: pedidos cortos de solo lectura que se contestan en el chat.
import { emitir } from '../base/bus.ts';
import { isRes } from '../base/eventos.ts';
import { uid } from '../base/texto.ts';
import { chatSis } from '../dominio/chat.ts';
import { MOD } from '../dominio/constantes.ts';
import { S, home, permBase } from '../dominio/estado.ts';
import { notaSes, sisEfi } from '../dominio/prompts.ts';
import { buscarProy } from '../dominio/tareas.ts';
import type { De } from '../dominio/acciones.ts';
import type { Modelo } from '../dominio/tipos.ts';
import type { FinClaude } from '../puente/claude.ts';
import { args } from '../puente/claude.ts';
import { oculta } from '../puente/escritorio.ts';
import { avisar } from './avisos.ts';
import { correr } from './claude.ts';
import { guardar } from './guardado.ts';
import { notaRelacionadas } from './historial.ts';
import { mcpEmp } from './mcp.ts';
import { EFI_VIVAS, limpiarPw, prepSesiones } from './sesiones.ts';

export async function efimera(a: De<'ephemeral'>) {
  const p = a.proyecto ? buscarProy(a.proyecto) : null;
  if (a.proyecto && !p) return 'No existe ese proyecto.';
  const pedido = String(a.pedido || '').trim();
  if (!pedido) return 'Falta el pedido.';
  const id = 'efi-' + uid().slice(0, 8);
  EFI_VIVAS.add(id);
  const cab = `⚡ **Ephemeral task**${p ? ' · ' + p.nombre : ''}: ${pedido.slice(0, 300)}`;
  const m = chatSis(cab + '\n\n⏳ Trabajando…', { efi: id });
  const ses = await prepSesiones({ id, proyectoId: p ? p.id : 'home' }).catch(() => []),
    sm = ses.find(x => x.slug === S.config.cuentaDef) || ses[0],
    mcp = await mcpEmp(p || { id: 'home', path: home }, { id }, sm).catch(() => null);
  const a2 = args({
    nueva: true,
    sesion: uid(),
    modelo: MOD.includes(a.modelo as Modelo) ? (a.modelo as Modelo) : S.config.mEmp,
    sistema: sisEfi(p),
    nombre: ('Ephemeral: ' + pedido).slice(0, 60),
    modo: S.config.modo,
    permisos: permBase(),
    denegar: ['Edit', 'Write', 'NotebookEdit'],
    mcp
  });
  a2.push('--no-session-persistence');
  let fin: string | null = null,
    err = '';
  const t0 = Date.now(),
    relE = await notaRelacionadas({ id, proyectoId: p?.id || '', titulo: pedido, detalle: '' });
  const cierre = (r?: FinClaude) => {
    const res = (fin ?? '').trim() || 'No terminó: ' + (err || r?.err || 'error desconocido').toString().trim().slice(-300);
    m.texto = cab + '\n\n' + res;
    m.dur = Date.now() - t0;
    delete m.efi;
    EFI_VIVAS.delete(id);
    S.efiRec = (S.efiRec || []).concat({ id, proyectoId: p?.id || '', pedido, resultado: res, t: Date.now() }).slice(-12);
    limpiarPw();
    if (oculta()) avisar('Ephemeral task lista: ' + pedido.slice(0, 80));
    emitir('chat');
    guardar();
    emitir('todo');
  };
  try {
    correr({
      cwd: p?.path || home,
      a: a2,
      prompt: pedido + relE + notaSes(ses, sm),
      onEvent: o => {
        if (isRes(o)) {
          if (o.is_error) err = String(o.result || 'error');
          else fin = o.result ?? '';
        }
      },
      onFin: cierre
    });
  } catch (e) {
    err = (e as Error).message;
    cierre();
  }
  guardar();
  emitir('todo');
  return 'ok';
}
