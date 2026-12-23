import { join, resolve } from 'node:path'
import { origin } from './build'

// Only development builds opt into the connector. Pin the approval origin
// at build time, never from the incoming chain link.
export async function installConnector(site: string, app: 'admin' | 'identity', local: string, identity: string) {
  const result = await Bun.build({
    entrypoints: [join(import.meta.dir, 'connect.ts')], outdir: site, target: 'browser', minify: true,
    define: { LOCAL: JSON.stringify(origin(local)) },
  })
  if (!result.success) throw new AggregateError(result.logs, 'Connector build failed')
  for (const path of app === 'admin' ? ['index.html'] : ['index.html', 'app/index.html']) {
    const file = join(site, path)
    const html = await Bun.file(file).text()
    const patched = html.replace(/<script type="module" src="([^"]+)"><\/script>/, '<meta name="mychain-browser-host" content="' + origin(identity) + '"><script type="module" data-app="$1" src="/connect.js"></script>')
    if (patched === html) throw Error('Missing app script in ' + path)
    await Bun.write(file, patched)
  }
}

if (import.meta.main) {
  const workspace = resolve(import.meta.dir, '..')
  const app = process.argv[2]
  if (app !== 'admin' && app !== 'identity') throw Error('Expected admin or identity')
  await installConnector(join(workspace, app, 'dist'), app,
    process.env.LOCAL_ORIGIN || 'http://127.0.0.1:5200', process.env.IDENTITY_ORIGIN || 'http://127.0.0.1:5194')
}
