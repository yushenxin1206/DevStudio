import { rm, mkdir } from 'node:fs/promises'
import { build } from 'esbuild'

const outdir = new URL('../lib/', import.meta.url)

await rm(outdir, { recursive: true, force: true })
await mkdir(outdir, { recursive: true })

await build({
  entryPoints: [new URL('../src/index.ts', import.meta.url).pathname],
  outfile: new URL('../lib/index.js', import.meta.url).pathname,
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  logLevel: 'info',
  // Bundle `yaml` (a CommonJS package) and give its internal `require` calls a
  // real Node resolver, so the tarball has no runtime npm dependencies.
  banner: {
    js: "import { createRequire as __devstudioCreateRequire } from 'node:module';\nconst require = __devstudioCreateRequire(import.meta.url);",
  },
})

const PLATFORM_MODULES = [
  'react',
  'react/jsx-runtime',
  'react-dom',
  'react-dom/client',
  '@deepseek-ai/cordis',
  'zod',
  '@tanstack/react-virtual',
  '@deepseek-ai/dsh-client-store',
  '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
  '@deepseek-ai/dsh-client-ui-dockkit',
]

await build({
  entryPoints: [new URL('../src/client/index.tsx', import.meta.url).pathname],
  outfile: new URL('../lib/client.js', import.meta.url).pathname,
  bundle: true,
  platform: 'browser',
  format: 'cjs',
  target: 'es2022',
  jsx: 'automatic',
  external: PLATFORM_MODULES,
  sourcemap: true,
  logLevel: 'info',
  define: {
    'process.env.NODE_ENV': '"production"',
  },
  banner: {
    js: "window.__ModuleLoader__.load({id:`@devstudio/dsh-coding`,factory:require=>{var module={exports:{}};var exports=module.exports;",
  },
  footer: {
    js: 'return module.exports}});',
  },
})

console.log('[devstudio] build complete')
