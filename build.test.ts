import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildLocal } from './build'

test('standalone static site includes both entry points, engines and connector', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'local-build-'))
  try {
    await buildLocal(dir, {})
    const read = (name: string) => Bun.file(join(dir, name))
    const html = await read('index.html').text()
    expect(await read('approve/index.html').text()).toBe(html)
    expect(await read('CNAME').text()).toBe('local.mychain.dev\n')
    expect(await read('.nojekyll').exists()).toBe(true)
    for (const name of ['revm.wasm', 'sql-wasm.wasm']) {
      expect([...new Uint8Array(await read(name).slice(0, 4).arrayBuffer())]).toEqual([0, 97, 115, 109])
    }
    for (const name of ['favicon.ico', 'apple-touch-icon.png', 'style.css', 'broker.js', 'explorer.html', 'explorer.js', 'explorer.css']) {
      expect(read(name).size).toBeGreaterThan(0)
    }
    const manager = await read('manager.js').text()
    expect(manager).toContain('https://admin.mychain.dev')
    expect(manager).toContain('https://use.mychain.dev')
    expect(await read('connect.js').text()).toContain('https://local.mychain.dev')
  } finally { rmSync(dir, { recursive: true, force: true }) }
})

test('approval origins must be distinct and use HTTPS or loopback', async () => {
  for (const ADMIN_ORIGIN of ['https://use.mychain.dev', 'https://local.mychain.dev', 'http://example.org',
    'https://user@example.org', 'https://example.org/path', 'https://example.org/?a=b'])
    await expect(buildLocal('dist', { ADMIN_ORIGIN })).rejects.toThrow()
})
