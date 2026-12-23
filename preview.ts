// Compose three independent static builds, using the same loopback origins
// on every run so Local's IndexedDB and browser permissions survive restarts.
import { join, resolve } from 'node:path'
import { cp } from 'node:fs/promises'

const workspace = resolve(import.meta.dir, '..')

export async function preview(dir: string, port = 5200) {
  const apps = ['local', 'admin', 'identity']
  const servers = apps.map((app, index) => {
    const base = join(dir, app)
    return Bun.serve({ hostname: '127.0.0.1', port: port ? port + index : 0, async fetch(req) {
      const path = new URL(req.url).pathname
      const file = Bun.file(join(base, path.endsWith('/') ? path + 'index.html' : path))
      if (!await file.exists()) return new Response(null, { status: 404 })
      return new Response(file, { headers: { 'x-frame-options': app === 'identity' ? 'SAMEORIGIN' : 'DENY', 'cache-control': 'no-store' } })
    } })
  })
  const stop = () => servers.forEach(server => server.stop(true))
  try {
    const [local, admin, identity] = servers.map(server => server.url.origin) as [string, string, string]
    await buildPreview(dir, local, admin, identity)
    return { local, admin, identity, stop }
  } catch (error) { stop(); throw error }
}

export async function buildPreview(dir: string, local: string, admin: string, identity: string) {
  const env = { ...process.env, ADMIN_ORIGIN: admin, IDENTITY_ORIGIN: identity, LOCAL_ORIGIN: local,
    CHAIN_URL: '', INVITE_ORIGIN: identity }
  for (const app of ['local', 'admin', 'identity']) {
    const site = join(dir, app)
    const proc = Bun.spawn(['bun', '--no-env-file', 'build.ts', site], {
      cwd: app === 'local' ? import.meta.dir : join(workspace, app), env, stderr: 'inherit',
    })
    if (await proc.exited) throw Error('Failed to build ' + app)
    if (app === 'local') continue
    // Install the matching connector in these preview copies only.
    await cp(join(dir, 'local/connect.js'), join(site, 'connect.js'))
    for (const path of app === 'admin' ? ['index.html'] : ['index.html', 'app/index.html']) {
      const file = join(site, path)
      const html = await Bun.file(file).text()
      const patched = html.replace(/<script type="module" src="([^"]+)"><\/script>/, '<meta name="mychain-browser-host" content="preview"><script type="module" data-app="$1" src="/connect.js"></script>')
      if (patched === html) throw Error('Missing app script in ' + path)
      await Bun.write(file, patched)
    }
  }
}

if (import.meta.main) {
  const site = await preview(join(import.meta.dir, '.preview'))
  console.log('Open ' + site.local + ' to create a browser host. Keep this tab open.')
}
