// Compose three independent static builds, using the same loopback origins
// on every run so Local's IndexedDB and browser permissions survive restarts.
import { existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { installConnector } from './connector'

const workspace = resolve(import.meta.dir, '..')

export async function preview(dir: string, port = 5200) {
  const apps = ['local', 'admin', 'identity']
  if (existsSync(join(workspace, 'labs/node_modules'))) apps.push('labs')
  const servers = apps.map((app, index) => {
    const base = join(dir, app)
    return Bun.serve({ hostname: '127.0.0.1', port: port ? port + index : 0, async fetch(req) {
      const path = new URL(req.url).pathname
      const file = Bun.file(join(base, path.endsWith('/') ? path + 'index.html' : path))
      if (!await file.exists()) return new Response(null, { status: 404 })
      return new Response(file, { headers: { 'x-frame-options': app === 'identity' || app === 'labs' || path === '/explorer.html' ? 'SAMEORIGIN' : 'DENY', 'cache-control': 'no-store' } })
    } })
  })
  const stop = () => servers.forEach(server => server.stop(true))
  try {
    const [local, admin, identity] = servers.map(server => server.url.origin) as [string, string, string]
    const labs = servers[3]?.url.origin
    await buildPreview(dir, local, admin, identity, labs)
    return { local, admin, identity, labs, stop }
  } catch (error) { stop(); throw error }
}

export async function buildPreview(dir: string, local: string, admin: string, identity: string, labs?: string) {
  if (labs) {
    const { buildLabs } = await import(join(workspace, 'labs/build.ts'))
    await buildLabs(join(dir, 'labs'), local)
  }
  const env = { ...process.env, LABS_ORIGIN: labs ?? 'http://127.0.0.1:5195', ADMIN_ORIGIN: admin, IDENTITY_ORIGIN: identity, LOCAL_ORIGIN: local,
    CHAIN_URL: '', INVITE_ORIGIN: identity }
  for (const app of ['local', 'admin', 'identity'] as const) {
    const site = join(dir, app)
    const proc = Bun.spawn(['bun', '--no-env-file', 'build.ts', site], {
      cwd: app === 'local' ? import.meta.dir : join(workspace, app), env, stderr: 'inherit',
    })
    if (await proc.exited) throw Error('Failed to build ' + app)
    if (app === 'local') continue
    await installConnector(site, app, local, identity)
  }
}

if (import.meta.main) {
  const site = await preview(join(import.meta.dir, '.preview'))
  console.log('Open ' + site.local + ' to create a browser host. Keep this tab open.')
}
