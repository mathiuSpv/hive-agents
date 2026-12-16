// Contrato con Go: los métodos que atiende gx_call y la forma en que la página los usa.
// Un test de Go compara los nombres de Metodos y los campos de estas interfaces con los del puente.

type Codificacion = 'utf8' | 'base64';
export interface OpcionesExec {
  cwd?: string;
  env?: Record<string, string>;
  /** En milisegundos; sin él, espera hasta que el comando termine. */
  timeout?: number;
  input?: string;
  /** Solo para spawn: el programa corre en esa distro de WSL. cwd es de Linux ("~" es la carpeta personal) y exe puede ser "claude". */
  distro?: string;
}
interface ResultadoExec {
  stdout: string;
  stderr: string;
  code: number;
  signal: string | null;
  truncated: boolean;
}
interface EntradaDir {
  name: string;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
}
interface EstadoArchivo {
  size: number;
  mode: number;
  mtimeMs: number;
  ctimeMs: number;
  birthtimeMs: number;
  isFile: boolean;
  isDirectory: boolean;
  isSymbolicLink: boolean;
}
export interface InfoProceso {
  pid: number;
  ppid: number;
  nombre: string;
  cmd: string;
  t: number;
}
/** Lo que hay en este sistema o en una distro. claude y git son rutas, vacías si no están. */
export interface Deteccion {
  claude: string;
  git: string;
  /** La carpeta personal en ese entorno, y la misma vista desde HiveAgents. */
  home: string;
  casa: string;
  path: string;
  /** Por qué no se pudo mirar. */
  falla: string;
}
export interface DocIndice {
  id: string;
  proyecto: string;
  proyectoId: string;
  titulo: string;
  pedido: string;
  resumen: string;
  ticket?: string;
  rama?: string;
  agente?: string;
  rol?: string;
  estado: string;
  origen: string;
  jefeId?: string;
  creada: number;
  act: number;
}
interface ConsultaIndice {
  id: string;
  proyectoId: string;
  ticket: string;
  texto: string;
  excluir: string[];
  limite: number;
}
interface Relacionada {
  id: string;
  proyecto: string;
  titulo: string;
  estado: string;
  agente: string;
  act: number;
  resumen: string;
  archivos: string[] | null;
  motivos: string[];
}
type RefIndice = [tipo: 'ticket' | 'pr' | 'commit' | 'rama', valor: string];
interface EstadoPerfil {
  existe: boolean;
  microsoft: boolean;
}
interface ItemBandeja {
  label: string;
  enabled: boolean;
  sep: boolean;
}

/** Métodos del puente: [argumentos, respuesta]. Los que no responden nada devuelven null. */
export interface Metodos {
  log: [[texto: string], null];
  homedir: [[], string];
  sistema: [[], 'windows' | 'linux'];
  readFile: [[ruta: string, enc: Codificacion], string];
  writeFile: [[ruta: string, datos: string, enc: Codificacion], null];
  appendFile: [[ruta: string, datos: string, enc: Codificacion], null];
  readdir: [[ruta: string], EntradaDir[]];
  stat: [[ruta: string], EstadoArchivo];
  exists: [[ruta: string], boolean];
  mkdir: [[ruta: string, recursivo: boolean], null];
  rm: [[ruta: string, recursivo: boolean, forzar: boolean], null];
  rename: [[de: string, a: string], null];
  copyFile: [[de: string, a: string], null];
  exec: [[comando: string, o: OpcionesExec], ResultadoExec];
  spawn: [[id: string, exe: string, args: string[], o: OpcionesExec], { pid: number }];
  terminal: [[exe: string, args: string[], cwd: string, distro: string], null];
  stdin: [[id: string, datos: string, cerrar: boolean], null];
  kill: [[id: string], null];
  soltar: [[id: string], null];
  arbol: [[id: string], InfoProceso[]];
  distros: [[], string[]];
  detectar: [[distro: string], Deteccion];
  openPath: [[ruta: string], null];
  showItem: [[ruta: string], null];
  notify: [[texto: string, tareaId: string], null];
  launch: [[exe: string, args: string[]], null];
  procs: [[filtro: string], string];
  killpid: [[pid: number], null];
  artifact: [[link: string, exe: string, distro: string], string];
  perfilCopia: [[origen: string, destino: string], null];
  perfilEstado: [[carpeta: string], EstadoPerfil];
  idxSync: [[docs: DocIndice[]], number];
  idxRel: [[q: ConsultaIndice], Relacionada[]];
  idxRefs: [[tareaId: string], RefIndice[]];
  idxDirs: [[tareaId: string], string[]];
  idxArch: [[tareaId: string], string[]];
  ultimoUso: [[], unknown];
  show: [[], null];
  /** Termina la app. La página lo llama cuando ya guardó, después de __gx.salir(). */
  salir: [[], null];
  ventanaChat: [[titulo: string], boolean];
  setIcon: [[dataUrl: string], { written: boolean }];
  tray: [[icono: string, titulo: string, items: ItemBandeja[]], boolean];
}

/** Proceso lanzado con spawn, con su salida en vivo. */
export interface Proceso {
  /** En WSL, el de Linux. */
  pid: Promise<number | null>;
  stdout: { on(e: 'data', f: (s: string) => void): void };
  stderr: { on(e: 'data', f: (s: string) => void): void };
  stdin: { write(d: string): Promise<unknown>; end(): Promise<unknown> };
  on(e: 'exit' | 'close', f: (code: number) => void): void;
  on(e: 'error', f: (e: Error) => void): void;
  /** Termina el proceso y todos sus hijos. */
  kill(): Promise<unknown>;
  /** Desde acá, kill() termina solo el proceso y deja a sus hijos. */
  soltar(): Promise<unknown>;
  /** Sus hijos, nietos, etc. */
  arbol(): Promise<InfoProceso[]>;
}
interface ItemMenu {
  label?: string;
  enabled?: boolean;
  type?: 'separator';
  click?: () => void;
}

/** Lo que la página recibe de window.claude.use('desktop'). Lo arma shim.ts. */
export interface Escritorio {
  window: { show(): Promise<null> };
  app: {
    dock: { setIcon(dataUrl: string): Promise<{ written: boolean }> };
    ventanaChat(titulo: string): Promise<boolean>;
    alSalir(f: () => Promise<unknown>): void;
  };
  fs: {
    readFile(ruta: string, enc?: Codificacion): Promise<string>;
    writeFile(ruta: string, datos: string, enc?: Codificacion): Promise<null>;
    appendFile(ruta: string, datos: string, enc?: Codificacion): Promise<null>;
    readdir(ruta: string): Promise<EntradaDir[]>;
    stat(ruta: string): Promise<EstadoArchivo>;
    exists(ruta: string): Promise<boolean>;
    mkdir(ruta: string, o?: { recursive?: boolean }): Promise<null>;
    rm(ruta: string, o?: { recursive?: boolean; force?: boolean }): Promise<null>;
    rename(de: string, a: string): Promise<null>;
    copyFile(de: string, a: string): Promise<null>;
  };
  childProcess: { exec(comando: string, o?: OpcionesExec): Promise<ResultadoExec>; spawn(exe: string, args?: string[], o?: OpcionesExec): Proceso };
  entorno: {
    /** Las distros de WSL instaladas, con la predeterminada primero. No arranca ninguna. */
    distros(): Promise<string[]>;
    /** Sin distro, este sistema. Si la distro está apagada, la arranca. */
    detectar(distro: string): Promise<Deteccion>;
    /** Abre claude en una ventana de consola. Con distro, es el de ahí (exe no se usa) y cwd es de Linux. */
    terminal(exe: string, args: string[], cwd: string, distro: string): Promise<null>;
  };
  os: { homedir(): Promise<string>; sistema(): Promise<'windows' | 'linux'> };
  shell: { openPath(ruta: string): Promise<null>; showItemInFolder(ruta: string): Promise<null> };
  notification: {
    /** Con tareaId, el clic trae la ventana al frente y avisa por alTocar. */
    show(o: { body: string; tareaId?: string }): Promise<null>;
    /** f recibe el comienzo del id de la tarea. */
    alTocar(f: (id: string) => void): void;
  };
  idx: {
    sync(docs: DocIndice[]): Promise<number>;
    rel(q: ConsultaIndice): Promise<Relacionada[]>;
    refs(tareaId: string): Promise<RefIndice[]>;
    dirs(tareaId: string): Promise<string[]>;
    arch(tareaId: string): Promise<string[]>;
    uso(): Promise<unknown>;
  };
  artifact: { leer(link: string, exe: string, distro: string): Promise<string> };
  browser: {
    launch(exe: string, args?: string[]): Promise<null>;
    procs(filtro: string): Promise<string>;
    kill(pid: number): Promise<null>;
    copiarPerfil(origen: string, destino: string): Promise<null>;
    estadoPerfil(carpeta: string): Promise<EstadoPerfil>;
  };
  tray: { set(o: { icon?: string; toolTip?: string; title?: string; menu?: ItemMenu[] }): Promise<boolean> };
}
