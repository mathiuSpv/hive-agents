// Tema y diálogo de ajustes.
import { nomSistema } from '../base/sistema.ts';
import { esc } from '../base/texto.ts';
import { fecha } from '../base/tiempo.ts';
import { CATS, COM_MAX, COM_RONDAS, MOD } from '../dominio/constantes.ts';
import { critCats } from '../dominio/escalaciones.ts';
import { detectados, distros, enDistro, entGeneral, entProy, nomEnt, sirve } from '../dominio/entornos.ts';
import { S, claudeExe } from '../dominio/estado.ts';
import { comElegidos, comMax, comRondas, panelMods } from '../dominio/limites.ts';
import { revisoresDe } from '../dominio/revisores.ts';
import type { Categoria, Config, IdEntorno, Modelo } from '../dominio/tipos.ts';
import { avisarFaltantes, cargarRoles, detectar, elegirGeneral } from '../servicios/entornos.ts';
import { guardar } from '../servicios/guardado.ts';
import { cargarRevisores } from '../servicios/revisores.ts';
import { prepararOrq } from '../servicios/orquestador.ts';
import { planificar } from '../servicios/planificador.ts';
import { abrirDlg, cerrarDlg } from './dialogos.ts';
import { $ } from './dom.ts';
import { render } from './pintar.ts';
import { ventanaChat } from './ui.ts';

const selMod = (id: string, n: string, v: Modelo) =>
  `<label>${n}<select id="${id}">${MOD.map(m => `<option${m === v ? ' selected' : ''}>${m}</option>`).join('')}</select></label>`;
const temas = () => [
  ['claro', '☀️', 'Claro'],
  ['oscuro', '🌙', 'Oscuro'],
  ['sistema', '🖥️', 'Como ' + nomSistema()]
];
function temaEf() {
  const t = S.config?.tema || 'oscuro';
  return t === 'sistema' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light') : t === 'claro' ? 'light' : 'dark';
}
export function aplicarTema() {
  const v = temaEf();
  document.documentElement.setAttribute('data-theme', v);
  ventanaChat()?.document.documentElement.setAttribute('data-theme', v);
}
const entornos = (): IdEntorno[] => ['windows', ...distros.map(enDistro)];
/** Qué claude y qué git hay en cada entorno, según lo último que se miró. */
const estadoEnt = () =>
  entornos()
    .map(e => {
      const d = detectados.get(e),
        claude = (e === 'windows' && S.config.claude) || d?.claude;
      return `<li><b>${esc(nomEnt(e))}</b>: ${!d ? 'sin mirar' : d.falla ? '⚠️ ' + esc(d.falla) : `${claude ? `✓ claude <code>${esc(claude)}</code>` : '⚠️ sin claude'} · ${d.git ? '✓ git' : '⚠️ sin git'}`}</li>`;
    })
    .join('');
/** Dónde corre cada cosa. Sin WSL no hay nada que elegir. */
function ajustesEnt() {
  if (!distros.length) return '';
  const sel = (id: string, n: string, v: IdEntorno, L: IdEntorno[]) =>
    `<label>${n}<select class="a-ent" data-id="${esc(id)}">${[...new Set([...L, v])].map(e => `<option value="${esc(e)}"${e === v ? ' selected' : ''}>${esc(nomEnt(e))}</option>`).join('')}</select></label>`;
  return `<details class="ajd" open><summary>Dónde corren Claude Code y git</summary><div class="two">${sel('', 'Orquestador', entGeneral(), entornos())}${S.proyectos
    .map(p =>
      sel(
        p.id,
        esc(p.nombre),
        entProy(p),
        entornos().filter(e => sirve(e, p.path))
      )
    )
    .join('')}</div><p class="hint">Las tareas que ya arrancaron siguen donde estaban.</p><ul class="hint" id="a-ents">${estadoEnt()}</ul><div class="bt"><button type="button" data-a="entornos">Buscar de nuevo</button></div></details>`;
}
/** Mira todos los entornos y actualiza el diálogo a medida que contestan. */
export async function buscarEntornos() {
  const pinta = (h: string) => {
    const u = document.querySelector('#a-ents');
    if (u) u.innerHTML = h;
  };
  pinta('<li>Buscando…</li>');
  await Promise.all(entornos().map(e => detectar(e, true)));
  pinta(estadoEnt());
}
/** Guarda los entornos elegidos. */
function guardarEntornos() {
  const nuevos = new Set<IdEntorno>();
  for (const s of document.querySelectorAll<HTMLSelectElement>('#dlg .a-ent')) {
    const e = s.value as IdEntorno,
      p = S.proyectos.find(x => x.id === s.dataset.id);
    if (p ? entProy(p) === e : s.dataset.id || entGeneral() === e) continue;
    if (p) p.entorno = e;
    else S.config.entorno = e;
    nuevos.add(e);
  }
  for (const e of nuevos) {
    avisarFaltantes(e);
    cargarRoles(e).then(render);
  }
  if (nuevos.size) prepararOrq();
}
export function modalAjustes() {
  const ck = (id: string, on: boolean, txt: string, ayuda: string) =>
    `<label class="chk tg"><input type="checkbox" id="${id}"${on ? ' checked' : ''}><span>${txt}${ayuda ? `<small>${ayuda}</small>` : ''}</span></label>`;
  const MODOS = [
    ['default', 'Pedir OK antes de editar o ejecutar'],
    ['acceptEdits', 'Editar sin preguntar, pedir OK para comandos'],
    ['auto', 'Automático: Claude decide qué preguntar'],
    ['plan', 'Solo planificar, sin cambios'],
    ['skip', 'Sin preguntar nada (riesgoso)']
  ];
  const tab = (k: string, n: string) => `<button type="button" class="ajt${k === 'gen' ? ' on' : ''}" data-a="ajTab" data-id="${k}">${n}</button>`;
  abrirDlg(
    'ajustes',
    `<h2>Ajustes</h2><div class="ajts">${tab('gen', 'General')}${tab('agt', 'Agentes')}${tab('con', 'Consultas')}${tab('com', 'Comité')}${tab('ava', 'Avanzado')}</div>
  <section class="ajs on" data-s="gen"><div class="temas" role="radiogroup" aria-label="Tema">${temas().map(([k, i, n]) => `<button type="button" class="tema${(S.config.tema || 'oscuro') === k ? ' on' : ''}" data-a="tema" data-id="${k}" role="radio" aria-checked="${(S.config.tema || 'oscuro') === k}" title="${n}" aria-label="${n}">${i}</button>`).join('')}</div><div class="two">${selMod('a-memp', 'Modelo de los agentes', S.config.mEmp)}${selMod('a-mpm', 'Modelo del Orquestador', S.config.mPm)}</div>
    <label>Agentes en paralelo<input id="a-max" inputmode="numeric" value="${S.config.maxPar || ''}" placeholder="Sin límite"></label>
    ${ck('a-conf', S.config.orqConfirma !== false, 'Confirmar los planes del Orquestador', 'Te muestra el plan y espera tu OK antes de ejecutarlo.')}
    ${ck('a-vig', S.config.vigilar !== false, 'Frenar agentes trabados', '20 min sin señales o repitiendo la misma acción.')}
    <p class="hint">Con el plan al 75 % se frena lo de prioridad baja; al 90 %, todo menos lo de prioridad alta.</p></section>
  <section class="ajs" data-s="agt"><label>Permisos de los agentes<select id="a-modo">${MODOS.map(([m, n]) => `<option value="${m}"${m === S.config.modo ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
    <p class="hint">"Sin preguntar nada" deja a cada agente ejecutar cualquier comando y editar cualquier archivo de su carpeta, incluidos borrados, commits y push.</p>
    <details class="ajd"><summary>Reglas permitidas sin preguntar</summary><textarea id="a-perm" rows="5" class="mono">${esc(S.config.permisos)}</textarea><p class="hint">Una regla por línea. Lo demás se bloquea y te llega en el chat y en 🔔; al aprobar, vale para el turno siguiente.</p></details>
    ${S.cuentas?.length ? `<details class="ajd"><summary>Sesiones del navegador (${S.cuentas.length})</summary><p class="hint">La marcada es la que usan los agentes por defecto.</p>${S.cuentas.map(c => `<div class="erow"><label class="chk"><input type="radio" name="a-cdef" value="${esc(c.slug)}"${S.config.cuentaDef === c.slug ? ' checked' : ''}> ${esc(c.cuenta)}</label><span class="hint">${c.estado === 'ok' ? 'desde ' + fecha(c.desde) : 'sin iniciar'}</span><button class="ib" data-a="olvidarCuenta" data-id="${esc(c.slug)}" title="Olvidar sesión" aria-label="Olvidar sesión">🗑</button></div>`).join('')}</details>` : ''}</section>
  <section class="ajs" data-s="con">${ck('a-auto', S.config.autoChad !== false, 'El Orquestador resuelve las consultas simples', 'Solo te pasa las importantes.')}
    <p class="hint">Siempre te llegan directo las consultas sobre:</p><div class="chks">${Object.entries(CATS)
      .map(
        ([k, n]) =>
          `<label class="chk"><input type="checkbox" class="a-crit" value="${k}"${critCats().includes(k as Categoria) ? ' checked' : ''}> ${esc(n)}</label>`
      )
      .join('')}</div>
    <details class="ajd"><summary>Más palabras que la vuelven crítica</summary><textarea id="a-cre" rows="3" class="mono" placeholder="Una expresión regular por línea">${esc(S.config.criticas?.re || '')}</textarea></details>
    ${ck('a-panel', S.config.panel !== false, 'Panel de agentes para consultas técnicas', 'Votan antes de pasártela: si coinciden se resuelve; si no, te llega con los votos.')}
    <div class="two"><label>Modelos del panel<input id="a-pmods" value="${esc(panelMods().join(','))}" placeholder="3 a 5, separados por coma"></label><label>Apagar el panel con el plan al (%)<input id="a-ptope" inputmode="numeric" value="${S.config.panelTope ?? 75}"></label></div></section>
  <section class="ajs" data-s="com">${ck('a-com', S.config.comite !== false, 'Comité de aprobación', 'Cuando una tarea termina con cambios, agentes de cada sector la revisan en paralelo. Si piden cambios, vuelve al agente (hasta ' + comRondas() + (comRondas() === 1 ? ' ronda' : ' rondas') + ') antes de llegarte.')}
    <p class="hint">Sectores que revisan:</p><div class="chks" id="a-secs">${chksRevisores()}</div>
    <div class="two"><label>Rondas de cambios<input id="a-cron" inputmode="numeric" value="${comRondas()}"></label><label>Revisores como mucho<input id="a-cmax" inputmode="numeric" value="${comMax()}"></label></div>
    <label>Modelo del comité<select id="a-cmod">${MOD.map(m => `<option value="${m}"${m === (S.config.comiteMod || 'sonnet') ? ' selected' : ''}>${m[0].toUpperCase() + m.slice(1)}</option>`).join('')}</select></label></section>
  <section class="ajs" data-s="ava"><label>Programa claude${distros.length ? ' en Windows' : ''}<input id="a-claude" value="${esc(S.config.claude)}" placeholder="${esc(claudeExe())}"></label><p class="hint">Dejalo vacío para usar el que encuentra HiveAgents.</p>${ajustesEnt()}</section>
  <div class="bt end"><button type="button" data-a="cerrarDlg">Cancelar</button><button class="pri">Guardar</button></div>`
  );
  // Un .md que la persona agregó o cambió desde la última lectura aparece sin reiniciar. Lo que ya tocó en las casillas queda.
  cargarRevisores().then(() => {
    const caja = document.querySelector<HTMLElement>('#dlg #a-secs');
    if (!caja) return;
    const antes = new Map([...caja.querySelectorAll<HTMLInputElement>('.a-sec')].map(e => [e.value, e.checked]));
    caja.innerHTML = chksRevisores(antes);
  });
}
/** Las casillas de los revisores de la persona. marcadas: lo que ya está en pantalla, para no pisarlo. */
function chksRevisores(marcadas = new Map<string, boolean>()) {
  const elegidos = comElegidos();
  return revisoresDe()
    .map(
      r =>
        `<label class="chk" title="${esc(r.foco)}"><input type="checkbox" class="a-sec" value="${esc(r.nombre)}"${(marcadas.get(r.nombre) ?? elegidos.includes(r.nombre)) ? ' checked' : ''}> ${esc(r.titulo)}</label>`
    )
    .join('');
}
/** Los revisores elegidos. Los que no tienen casilla (de un entorno que todavía no se leyó) se conservan; si son los de por defecto no se guardan, así un revisor nuevo con por-defecto también revisa. */
function revisoresElegidos() {
  const vistos = new Set([...document.querySelectorAll<HTMLInputElement>('#dlg .a-sec')].map(e => e.value));
  const sec = [...new Set([...marcadas('#dlg .a-sec'), ...(S.config.comiteSec || []).filter(k => !vistos.has(k))])];
  const def = revisoresDe().filter(r => r.defecto).map(r => r.nombre);
  return sec.length === def.length && def.every(k => sec.includes(k)) ? undefined : sec;
}
/** Un número de Ajustes, acotado: si no se entiende queda el que había; si es el de siempre no se guarda, para que siga a futuros cambios de fábrica. */
function numero(txt: string, ahora: number, def: number, min: number, max: number) {
  const n = parseInt(txt);
  const x = Math.min(max, Math.max(min, Number.isFinite(n) ? n : ahora));
  return x === def ? undefined : x;
}
/** Los valores de las casillas marcadas. */
const marcadas = <T extends string>(sel: string) => [...document.querySelectorAll<HTMLInputElement>(sel + ':checked')].map(e => e.value as T);
export function guardarAjustes() {
  const v = (id: `a-${string}`) => $(`#${id}`).value.trim();
  const c: Partial<Config> = {
    claude: v('a-claude'),
    modo: v('a-modo') as Config['modo'],
    orqConfirma: $('#a-conf').checked,
    vigilar: $('#a-vig').checked,
    autoChad: $('#a-auto').checked,
    cuentaDef: marcadas('input[name=a-cdef]')[0] || S.config.cuentaDef,
    maxPar: Math.max(0, parseInt(v('a-max')) || 0),
    mEmp: v('a-memp') as Modelo,
    mPm: v('a-mpm') as Modelo,
    permisos: $('#a-perm').value,
    criticas: { cats: marcadas<Categoria>('.a-crit'), re: $('#a-cre').value },
    panel: $('#a-panel').checked,
    comite: $('#a-com').checked,
    comiteSec: revisoresElegidos(),
    comiteMod: MOD.find(m => m === v('a-cmod')) || 'sonnet',
    comiteRondas: numero(v('a-cron'), comRondas(), COM_RONDAS, 1, 5),
    comiteMax: numero(v('a-cmax'), comMax(), COM_MAX, 1, 12),
    panelMods: v('a-pmods'),
    panelTope: Math.min(100, Math.max(0, parseInt(v('a-ptope')) || 75))
  };
  // La sesión del Orquestador puede no estar con el programa nuevo: que empiece otra.
  const otro = c.claude !== S.config.claude;
  if (otro) S.orqEnt = 'otro';
  Object.assign(S.config, c);
  guardarEntornos();
  if (otro)
    elegirGeneral()
      .then(prepararOrq)
      .then(() => {
        guardar();
        render();
      });
  cerrarDlg();
  guardar();
  render();
  planificar();
}
export function escucharTema() {
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    if (S.config?.tema === 'sistema') aplicarTema();
  });
}
