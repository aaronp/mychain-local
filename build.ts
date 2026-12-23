import { join, resolve } from 'node:path'
import { cp } from 'node:fs/promises'

export function origin(value: string) {
  const url = new URL(value)
  const loopback = url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if ((!loopback && url.protocol !== 'https:') || url.href !== url.origin + '/')
    throw Error('Expected a bare HTTPS or loopback origin')
  return url.origin
}

export async function buildLocal(outdir: string, env = process.env) {
  const local = origin(env.LOCAL_ORIGIN || 'https://local.mychain.dev')
  const admin = origin(env.ADMIN_ORIGIN || 'https://admin.mychain.dev')
  const identity = origin(env.IDENTITY_ORIGIN || 'https://use.mychain.dev')
  const labs = origin(env.LABS_ORIGIN || 'https://try.mychain.dev')
  if (new Set([local, admin, identity, labs]).size !== 4) throw Error('Local, Admin, Identity and Labs require separate origins')
  const credentials = env.CREDENTIALS_ORIGIN ? origin(env.CREDENTIALS_ORIGIN) : ''
  if ([local, admin, identity, labs].includes(credentials)) throw Error('Credentials requires a separate origin')
  const here = import.meta.dir
  const result = await Bun.build({
    entrypoints: ['manager.ts', 'connect.ts'].map(file => join(here, file)), outdir,
    target: 'browser', minify: true,
    define: { CREDENTIALS: JSON.stringify(credentials), LABS: JSON.stringify(labs), LOCAL: JSON.stringify(local), ADMIN: JSON.stringify(admin), IDENTITY: JSON.stringify(identity) },
  })
  if (!result.success) throw new AggregateError(result.logs, 'Local build failed')
  await buildExplorer(outdir)
  for (const file of ['index.html', 'style.css', 'broker.js', 'favicon.ico', 'apple-touch-icon.png'])
    await cp(join(here, file), join(outdir, file))
  await cp(join(here, 'index.html'), join(outdir, 'approve/index.html'))
  await cp(Bun.resolveSync('sql.js/dist/sql-wasm.wasm', here), join(outdir, 'sql-wasm.wasm'))
  await cp(Bun.resolveSync('revm-wasm/revm.wasm', here), join(outdir, 'revm.wasm'))
  await Bun.write(join(outdir, '.nojekyll'), '')
  await Bun.write(join(outdir, 'CNAME'), 'local.mychain.dev\n')
}

export async function buildExplorer(outdir: string) {
  const here = import.meta.dir
  const explorer = await Bun.build({
    entrypoints: [join(here, 'explorer.ts')], outdir, format: 'iife', target: 'browser', minify: true,
  })
  if (!explorer.success) throw new AggregateError(explorer.logs, 'Explorer build failed')
  const layout = await Bun.file(join(here, 'explorer.html')).text()
  const markup = await Bun.file(join(here, 'vendor/explorer.html')).text()
  await Bun.write(join(outdir, 'explorer.html'), layout.replace('<!-- explorer -->', () => markup))
  await cp(join(here, 'vendor/explorer.css'), join(outdir, 'explorer.css'))
}

if (import.meta.main) await buildLocal(resolve(process.argv[2] ?? join(import.meta.dir, 'dist')))
