// Los .md se importan como texto: esbuild los embebe con --loader:.md=text y los tests los cargan con tests/md.ts.
declare module '*.md' {
  const texto: string;
  export default texto;
}
