// Comandos que publican: push, PR, merge, publicar paquetes y deploy. Lo que se repite sin que nadie mire no los puede correr, aunque el modo
// sea "sin permisos" o la persona los apruebe. Es una lista: un script que los tenga adentro la esquiva, así que reduce el riesgo, no lo elimina.
import { enLinux } from '../base/sistema.ts';
import type { IdEntorno, Item } from './tipos.ts';

/**
 * Programa y subcomandos. Leer (gh run view, kubectl get) queda permitido. Va corta a propósito: se manda en los argumentos de claude, que en
 * Windows no pueden pasar de 32 mil caracteres en total. Con $ al final, el comando termina ahí.
 */
const SUBCOMANDOS: [programa: string, subcomandos: string][] = [
  // Con opciones antes (git -C x push) hay que buscar la palabra suelta: un commit -m "add push" escrito así también se bloquea.
  ...['git', 'git.exe'].map((p): [string, string] => [p, 'push| push|subtree push|lfs push|-* push$|-* push ' + [...'"`);&>', "'"].map(c => '|-* push' + c).join('')]),
  // El * del medio deja lugar a las opciones de antes (gh -R x/y pr merge) y a la extensión (gh.exe).
  ['gh*pr', 'create|merge|edit|close|reopen|ready|review|comment'],
  ['gh*issue', 'create|edit|close|reopen|comment|delete'],
  ['gh*release', 'create|edit|upload|delete'],
  ['gh*workflow', 'run |enable|disable'],
  ['gh*run', 'rerun|cancel|delete'],
  ['gh*repo', 'create|edit|delete|sync|rename|archive'],
  // Sin estas opciones solo lee.
  ...['gh', 'gh.exe'].map((p): [string, string] => [p + ' api', '*-X|*--method|*--input|*--field|*--raw-field|-f|-F|* -f|* -F|*graphql']),
  ['glab*mr', 'create|merge|update|close|approve'],
  ['az*repos', 'create|update|delete|import'],
  ['az*repos pr', 'create|update|set-vote'],
  ['az*pipelines', 'run |create|update|delete|build queue|release create'],
  ['az*boards work-item', 'create|update|delete'],
  ['az', 'rest |devops invoke|deployment|webapp|functionapp|containerapp|staticwebapp|acr |aks '],
  ['npm', 'publish|-* publish|run* deploy|run* publish|run* release|deploy|-* run deploy'],
  ['yarn', 'publish|deploy|run deploy|run publish|run release'],
  ['bun', 'publish|run deploy|run publish'],
  ['lerna', 'publish'],
  ['changeset', 'publish'],
  ['npx', 'semantic-release|vercel$'],
  ['docker*', 'push|--push'],
  ['podman*', 'push'],
  ['kubectl', 'apply|create|delete|replace|patch|scale|set |rollout restart|rollout undo|-* apply|-* delete'],
  ['helm', 'install|upgrade|uninstall|rollback|push'],
  ...['terraform', 'tofu'].map((p): [string, string] => [p, 'apply|destroy|-* apply|-* destroy']),
  ['pulumi', 'up|destroy|-* up'],
  ['vercel', 'deploy|-|.'],
  ...['cdk', 'sam', 'serverless', 'sls', 'netlify', 'firebase', 'fly', 'flyctl', 'wrangler*', 'gcloud*app', 'gcloud*run', 'gcloud*functions'].map((p): [string, string] => [p, 'deploy']),
  // Con otros objetivos antes: make build deploy, mvn clean deploy -DskipTests.
  ...['mvn', 'mvnw', 'mvnw.cmd', 'make'].map((p): [string, string] => [p, 'deploy|* deploy$|* deploy ']),
  ['gcloud*builds', 'submit'],
  // Bajar de S3 queda permitido.
  ['aws*', 's3 cp * s3://|s3 sync * s3://|cloudformation deploy|lambda update-function-code|ecs update-service'],
  ...['cargo', 'poetry', 'uv', 'gradle', 'gradlew'].map((p): [string, string] => [p, 'publish']),
  ['twine', 'upload'],
  ['gem', 'push'],
  ['nuget', 'push'],
  ...['bash', 'ssh', '/sh', 'sudo sh'].map((p): [string, string] => [p, '*deploy']),
  ['rsync', '*:']
];
/** El * de adelante alcanza también a lo que va adentro de otro intérprete: bash -c "git push", wsl git push, /usr/bin/git push. */
const PUBLICA = [
  ...['scp ', 'sftp ', ...SUBCOMANDOS.flatMap(([p, L]) => L.split('|').map(s => `${p} ${s}`))].map(c => (c.endsWith('$') ? `*${c.slice(0, -1)}` : `*${c}*`)),
  'vercel',
  'sh *deploy*',
  './*deploy*'
];
/** Lo mismo con las herramientas de un servidor MCP, se llame como se llame. El agente directamente no las ve. */
const MCP = ['create*pull_request', 'update_pull_request', 'merge_pull', 'create_merge', 'merge_merge', 'accept_merge', 'push_', 'create_or_update_file', 'create_release', 'run_pipeline', 'run_workflow', 'run_trigger', 'publish', 'deploy_', 'create_deploy', 'trigger_deploy'].map(
  h => `mcp__*__*${h}*`
);
const re = (c: string) => new RegExp('^' + c.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^]*') + '$');
const RE = PUBLICA.map(re),
  RE_MCP = MCP.map(re);

/** Las reglas para --disallowedTools. Le ganan a cualquier permiso y al modo "sin permisos". */
export const reglasPublicar = (e: IdEntorno) =>
  (e === 'windows' && !enLinux() ? ['Bash', 'PowerShell'] : ['Bash']).flatMap(h => PUBLICA.map(c => `${h}(${c})`)).concat(MCP);
export const esComando = (i: Item) => i.tool === 'Bash' || i.tool === 'PowerShell';
/** Si esas reglas lo bloquean. Claude mira el comando entero y cada una de sus partes. */
export function publica(i: Item) {
  if (!esComando(i)) return RE_MCP.some(r => r.test(i.tool));
  const c = i.input?.command || '';
  return [c, ...c.split(/&&|\|\||[;|&\n]/)].some(s => RE.some(r => r.test(s.trim())));
}
