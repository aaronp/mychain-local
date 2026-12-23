// Only refreshing these snapshots requires a MyChain checkout. Bundle from
// its root so the linked packages and Solidity imports use the same versions.
import { join, resolve } from 'node:path'
import { unlinkSync } from 'node:fs'

const root = resolve(process.argv[2] || join(import.meta.dir, '../..'))
const entries = {
  host: `
    export { idbPersist, persistentSlots } from '@mychain/browser'
    export { prepareServiceRoot, Service } from '@mychain/chain'
    export { simpleWalletKey } from '@mychain/wallet'
    export { servePort } from '@mychain/sdk/auth'
    export { privateKeyToAccount } from 'viem/accounts'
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
