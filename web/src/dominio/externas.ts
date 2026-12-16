// Comandos de gh y az que el Orquestador puede correr sin el OK de la persona porque solo leen.
// Es una lista de lo permitido: un comando, una opción o un signo que no esté acá se rechaza.

const LECTURAS: Record<'gh' | 'az', string[]> = {
  gh: ['issue list', 'issue view', 'issue status', 'pr list', 'pr view', 'pr diff', 'pr checks', 'pr status', 'run list', 'run view', 'workflow list', 'workflow view', 'release list', 'release view'],
  az: [
    'boards work-item show',
    'boards query',
    'repos list',
    'repos show',
    'repos ref list',
    'repos pr list',
    'repos pr show',
    'repos pr policy list',
    'repos pr reviewer list',
    'repos pr work-item list',
    'pipelines list',
    'pipelines show',
    'pipelines runs list',
    'pipelines runs show',
    'pipelines build list',
    'pipelines build show'
  ]
};
// Afuera a propósito: --web/-w y --open abren un navegador, --watch no termina y --jq/--template leen variables de entorno.
const OPCIONES: Record<'gh' | 'az', Set<string>> = {
  gh: new Set(
    (
      '--repo -R --limit -L --state -s --json --search -S --label -l --assignee -a --author -A --comments -c --milestone -m --mention ' +
      '--base -B --head -H --draft -d --name-only --patch --required --log --log-failed --job -j --attempt --verbose -v --exit-status ' +
      '--workflow --branch -b --commit --event -e --status --user -u --created --all --yaml -y --ref -r'
    ).split(' ')
  ),
  az: new Set(
    (
      '--id --ids --org --organization --project -p --wiql --path --query --output -o --detect --status --top --skip --repository -r ' +
      '--source-branch -s --target-branch -t --creator --reviewer --include-links --expand --fields -f --as-of --name --folder-path ' +
      '--filter --query-order --branch --pipeline-ids --definition-ids --build-ids --result --reason --requested-for --only-show-errors'
    ).split(' ')
  )
};
const AZDO = /^https:\/\/(dev\.azure\.com|[\w-]+\.visualstudio\.com)(\/|$)/i,
  GITHUB = /^https:\/\/github\.com\//i;
/** Las que eligen a qué servidor se manda la credencial de la persona. */
const DESTINO: Record<string, RegExp> = { '--repo': /^[\w.-]+\/[\w.-]+$/, '-R': /^[\w.-]+\/[\w.-]+$/, '--org': AZDO, '--organization': AZDO };
/** Encadenan, redirigen o se expanden en sh o en cmd.exe (en Windows, az es un .cmd). */
const SIGNOS = /[&|<>^%!`$\\;()]|[\x00-\x1f\x7f]/;

export const lecturasTxt = () =>
  (['gh', 'az'] as const).map(p => LECTURAS[p].map(c => `${p} ${c}`).join(', ')).join(', ');

export interface Lectura {
  programa: 'gh' | 'az';
  args: string[];
}
/** El comando separado en argumentos, o por qué no se puede correr sin el OK. */
export function lecturaExterna(comando: unknown): Lectura | string {
  const s = String(comando || '').trim();
  if (!s) return 'Falta el comando.';
  const signo = SIGNOS.exec(s);
  if (signo) return `leer_externo acepta un solo comando, sin ${JSON.stringify(signo[0])}: no se puede encadenar, redirigir ni expandir.`;
  // Sin + adentro del grupo: anidados, una comilla sin cerrar tarda un tiempo exponencial.
  if (!/^(?:[^"']|"[^"]*"|'[^']*')+$/.test(s)) return 'Las comillas del comando no cierran.';
  const P = [...s.matchAll(/(?:[^\s"']|"[^"]*"|'[^']*')+/g)].map(m => m[0].replace(/"([^"]*)"|'([^']*)'/g, (_, a, b) => a ?? b));
  const [programa, ...args] = P;
  if (programa !== 'gh' && programa !== 'az') return 'leer_externo solo corre gh y az.';
  const n = [3, 2, 1].find(k => LECTURAS[programa].includes(args.slice(0, k).join(' ')));
  if (!n) return `"${P.slice(0, 4).join(' ')}" no está entre las lecturas permitidas.`;
  for (let i = n; i < args.length; i++) {
    const a = args[i]!;
    if (/"/.test(a)) return 'No se puede usar comillas dobles adentro de un valor.';
    if (a.startsWith('-')) {
      const [, op, pegado] = /^([^=]*)(?:=([\s\S]*))?$/.exec(a)!;
      if (!OPCIONES[programa].has(op!)) return `La opción ${op} no está entre las permitidas para leer.`;
      const destino = DESTINO[op!];
      if (destino && !destino.test(pegado ?? args[i + 1] ?? '')) return `El valor de ${op} no es un repo de GitHub ni una organización de Azure DevOps.`;
      if (programa === 'az' && pegado?.startsWith('@')) return 'No se puede cargar un valor desde un archivo con @.';
    } else if (programa === 'az' && a.startsWith('@')) return 'No se puede cargar un valor desde un archivo con @.';
    if (a.includes('://') && !(programa === 'gh' ? GITHUB : AZDO).test(a.replace(/^-[^=]*=/, ''))) return 'La dirección no es de GitHub ni de Azure DevOps.';
  }
  return { programa, args };
}
