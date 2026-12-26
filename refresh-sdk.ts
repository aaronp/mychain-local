// Only refreshing these snapshots requires a MyChain checkout. Bundle from
// its root so the linked packages and Solidity imports use the same versions.
import { join, resolve } from 'node:path'
import { unlinkSync } from 'node:fs'

const root = resolve(process.argv[2] || join(import.meta.dir, '../..'))
const entries = {
  host: `
    export { idbPersist, persistentSlots } from '@mychain/browser'
    export { prepareServiceRoot, Service } from '@mychain/chain'
    export { NodeClient } from '@mychain/protocol'
    export { inceptionKey, simpleWalletKey } from '@mychain/wallet'
    export { prepareChainCopy } from '@mychain/sdk/local'
    export { servePort } from '@mychain/sdk/auth'
    export { privateKeyToAccount } from 'viem/accounts'
  `,
  explorer: `
    export { views, byId } from './workspace/.active/explorer/src/views'
    export { project } from './workspace/.active/explorer/src/blocks'
  `,
  transport: `
    export { CHAIN_ID_RE, validChainAlias } from '@mychain/bundle'
    export { portFetch } from '@mychain/sdk/auth'
  `,
}
for (const [name, source] of Object.entries(entries)) {
  const entry = join(root, '.local-' + crypto.randomUUID() + '.ts')
  await Bun.write(entry, source)
  try {
    const proc = Bun.spawn(['bun', 'build', entry, '--target', 'browser', '--conditions', 'bun',
      '--loader', '.sol:text', '--minify', '--outfile', join(import.meta.dir, 'vendor', name + '.js')],
      { cwd: root, stdout: 'inherit', stderr: 'inherit' })
    if (await proc.exited) throw Error('Cannot bundle ' + name)
  } finally { unlinkSync(entry) }
}

const explorer = join(root, 'workspace/.active/explorer/src')
const { scene, sceneStyles } = await import(join(explorer, 'scene.ts'))
const html = await Bun.file(join(explorer, 'index.html')).text()
const markup = html.slice(html.indexOf('<div id="timeline"'), html.indexOf('</main>') + 7)
if (!markup.includes('<!-- scene -->')) throw Error('Unexpected Explorer markup')
const styles = await Promise.all(['base.css', 'style.css'].map(name => Bun.file(join(explorer, name)).text()))
await Bun.write(join(import.meta.dir, 'vendor/explorer.html'), markup.replace('<!-- scene -->', scene))
await Bun.write(join(import.meta.dir, 'vendor/explorer.css'), [...styles, sceneStyles].join('\n'))
